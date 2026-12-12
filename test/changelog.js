#!/usr/bin/env node
'use strict';

/**
 * @file Read a Minecraft Bedrock changelog and print it as sections.
 *
 *   node test/changelog.js 26.70
 *   node test/changelog.js 26.70 --section=API
 *   node test/changelog.js 26.70 --grep="Script API"
 *   node test/changelog.js --file=page.html
 *
 * Pages are parsed once and saved as JSON under test/changelog-data/, so the
 * next run reads a small local file. feedback.minecraft.net blocks bots, so
 * when that happens the same release is read from mcbe.news instead.
 *
 * @typedef {Object} Section  One heading and the lines below it.
 * @property {number} level   Heading level, 1 to 4.
 * @property {string} title   Heading text.
 * @property {string[]} lines Text lines until the next heading.
 *
 * @typedef {Object} Doc      One parsed changelog page.
 * @property {string} title   Page title.
 * @property {Section[]} sections Headings in page order.
 *
 * @typedef {Object} Loaded   A doc with where it came from.
 * @property {Doc} doc
 * @property {string} source  URL or file path.
 * @property {string} note    Extra message for the user; may be empty.
 */

const fs = require('node:fs');
const path = require('node:path');

const CACHE_DIR = path.join(__dirname, 'changelog-data');
const SECTION_INDEX = 'https://feedback.minecraft.net/hc/en-us/sections/360001186971-Release-Changelogs';
const FEEDBACK_ARTICLE = 'https://feedback.minecraft.net/hc/en-us/articles/';
const MIRROR = 'https://mcbe.news/changelogs/bedrock_edition_';
const USER_AGENT =
   'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const FETCH_TIMEOUT_MS = 20_000;
const VERSION_EXACT_RE = /^v?(\d{1,2})[.\-](\d{1,2})$/i;
const VERSION_TAIL_RE = /(?:^|[^\d.])(\d{1,2})[.\-](\d{1,2})$/;
const BLOCKED_RE = /Just a moment|cf-browser-verification/i;

const HELP = [
   'Usage: node test/changelog.js <version | article-id | url | file> [options]',
   '',
   '  26.70              version number',
   '  50315932701837     article id',
   '  <url>              full changelog URL',
   '  <file>             saved HTML file',
   '',
   '  --sections         list top-level sections (default)',
   '  --section=NAME     print one section, by number or part of title',
   '  --grep=TEXT        print only lines that contain TEXT',
   '  --json             JSON output',
   '  --file=PATH        read saved HTML',
   '  --refresh          download again and overwrite the cache',
   '  --list             list cached versions',
   '  --no-mirror        do not fall back to mcbe.news',
   '  --help             this text',
].join('\n');

/* ---------- text helpers ---------- */

/**
 * One Unicode code point, or empty text when the number is out of range.
 * @param {number} value
 * @returns {string}
 */
function codePoint(value) {
   return value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '';
}

/**
 * Turn HTML entities into plain characters.
 * @param {string} input
 * @returns {string}
 */
function decodeEntities(input) {
   return input
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => codePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => codePoint(Number(dec)))
      .replace(/&amp;/g, '&'); // last, so "&amp;lt;" becomes "&lt;"
}

/**
 * Strip tags from an HTML fragment and keep line breaks.
 * @param {string} html
 * @returns {string}
 */
function toPlainText(html) {
   return decodeEntities(
      html
         .replace(/<script[\s\S]*?<\/script>/gi, '')
         .replace(/<style[\s\S]*?<\/style>/gi, '')
         .replace(/<li[^>]*>/gi, '\n- ')
         .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
         .replace(/<br\s*\/?>/gi, '\n')
         .replace(/<[^>]+>/g, ''),
   );
}

/**
 * Split text into trimmed, non-empty lines.
 * @param {string} text
 * @returns {string[]}
 */
function toLines(text) {
   return text
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
}

/**
 * Read one heading or paragraph as a single line.
 * @param {string} html
 * @returns {string}
 */
function toText(html) {
   return toLines(toPlainText(html))[0] || '';
}

/* ---------- HTML parsing ---------- */

/**
 * Index of the </div> that closes the div starting at `from`.
 * @param {string} html
 * @param {number} from  Index of the opening div tag.
 * @returns {number} Index of the closing tag, or the end of the page.
 */
function divEnd(html, from) {
   const tagRe = /<div\b[^>]*>|<\/div\s*>/gi;
   tagRe.lastIndex = from;
   let depth = 1;
   let match;
   while ((match = tagRe.exec(html))) {
      if (match[0].startsWith('</')) {
         depth--;
         if (depth === 0) return match.index;
      } else {
         depth++;
      }
   }
   return html.length;
}

/**
 * Pick the article body when the page has one, else use the whole page.
 * The body ends at its own closing tag, so nested divs stay inside.
 * @param {string} html
 * @returns {string}
 */
function articleBody(html) {
   const open = html.match(/<div[^>]+class="[^"]*(?:article-body|changelog-content)[^"]*"[^>]*>/i);
   if (open) {
      const start = open.index + open[0].length;
      const end = divEnd(html, open.index);
      if (end > start) return html.slice(start, end);
   }
   const article = html.match(/<article[\s\S]*?<\/article>/i);
   return article ? article[0] : html;
}

/**
 * Parse a changelog page into a title and a heading list.
 * @param {string} html
 * @returns {Doc}
 */
function parseDoc(html) {
   const body = articleBody(html);
   const title = toText((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [, ''])[1]);

   /** @type {{level: number, title: string, start: number, end: number}[]} */
   const marks = [];
   const headingRe = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
   let match;
   while ((match = headingRe.exec(body))) {
      marks.push({ level: Number(match[1]), title: toText(match[2]), start: match.index, end: headingRe.lastIndex });
   }
   if (!marks.length) throw new Error('No headings found. The page layout changed, or this is not a changelog.');

   const sections = marks.map((mark, index) => {
      const stop = index + 1 < marks.length ? marks[index + 1].start : body.length;
      return { level: mark.level, title: mark.title, lines: toLines(toPlainText(body.slice(mark.end, stop))) };
   });

   return { title, sections };
}

/**
 * True for a heading that only names the version, such as "v26.70".
 * @param {string} title
 * @returns {boolean}
 */
function isVersionHeading(title) {
   return /^v?\d+\.\d+/i.test(title.trim());
}

/**
 * Top-level sections, with version-only headings removed.
 * @param {Doc} doc
 * @returns {Section[]}
 */
function topSections(doc) {
   return doc.sections.filter((section) => section.level === 2 && !isVersionHeading(section.title));
}

/**
 * The level-2 section that owns a section.
 * @param {Doc} doc
 * @param {Section} section
 * @returns {Section}
 */
function parentOf(doc, section) {
   for (let index = doc.sections.indexOf(section); index >= 0; index--) {
      if (doc.sections[index].level === 2) return doc.sections[index];
   }
   return doc.sections[0];
}

/* ---------- version handling ---------- */

/**
 * Read "26.70" style versions. The number is used as written (leading zero
 * dropped), so 26.5 and 26.50 stay two different releases. The number must be
 * the whole input, or the end of a path such as bedrock_edition_26.70, so a
 * longer string like 1.21.70 is not read as 21.70.
 * @param {string} input
 * @returns {{key: string}|null}
 */
function parseVersion(input) {
   const text = (input || '').trim();
   const match = text.match(VERSION_EXACT_RE) || text.match(VERSION_TAIL_RE);
   if (!match) return null;
   return { key: match[1] + '.' + match[2].replace(/^0(?=\d)/, '') };
}

/* ---------- cache ---------- */

/**
 * @param {string} version
 * @returns {string} absolute cache file path
 */
function cacheFile(version) {
   return path.join(CACHE_DIR, 'bedrock_' + version + '.json');
}

/**
 * Read a cached doc. Returns null on a missing or damaged file.
 * @param {string} version
 * @returns {{doc: Doc, source: string, fetchedAt: string, file: string}|null}
 */
function readCache(version) {
   const file = cacheFile(version);
   try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(raw.sections)) return null;
      return { doc: { title: String(raw.title || ''), sections: raw.sections }, source: raw.source || '', fetchedAt: raw.fetchedAt || '', file };
   } catch {
      return null;
   }
}

/**
 * Write a doc to the cache via a temp file, so a crash cannot leave half a file.
 * @param {string} version
 * @param {Doc} doc
 * @param {string} source
 * @returns {string} the cache file path
 */
function writeCache(version, doc, source) {
   fs.mkdirSync(CACHE_DIR, { recursive: true });
   const file = cacheFile(version);
   const temp = file + '.tmp';
   const data = { version, source, fetchedAt: new Date().toISOString(), title: doc.title, sections: doc.sections };
   fs.writeFileSync(temp, JSON.stringify(data, null, 1));
   fs.renameSync(temp, file);
   return file;
}

/* ---------- network ---------- */

/**
 * Fetch a page. Cloudflare answers 403 for bots; that counts as a failure.
 * @param {string} url
 * @returns {Promise<{ok: boolean, status: number, text: string}>}
 */
async function fetchHtml(url) {
   const response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
   });
   const text = await response.text();
   const blocked = response.status === 403 || BLOCKED_RE.test(text);
   return { ok: response.ok && !blocked, status: response.status, blocked, text };
}

/**
 * Short description of a failed fetch, so a bot block is not reported as a
 * plain HTTP 200.
 * @param {{status: number, blocked: boolean}} response
 * @returns {string}
 */
function failureText(response) {
   return response.blocked ? 'HTTP ' + response.status + ' (blocked page)' : 'HTTP ' + response.status;
}

/**
 * Resolve the input to text: local file, cache, feedback.minecraft.net, mirror.
 * @param {string|null} input
 * @param {{allowMirror: boolean, refresh: boolean}} settings
 * @returns {Promise<Loaded>}
 */
async function loadDoc(input, settings) {
   if (input && fs.existsSync(input)) {
      return { doc: parseDoc(fs.readFileSync(input, 'utf8')), source: input, note: '' };
   }

   const version = parseVersion(input || '');
   if (version && !settings.refresh) {
      const cached = readCache(version.key);
      if (cached) {
         const relative = path.relative(__dirname, cached.file).split(path.sep).join('/');
         const day = cached.fetchedAt ? ' (' + cached.fetchedAt.slice(0, 10) + ')' : '';
         return { doc: cached.doc, source: cached.source, note: 'cache ' + relative + day };
      }
   }

   let url = input || '';
   if (!/^https?:\/\//i.test(url)) {
      if (/^\d{6,}$/.test(url)) url = FEEDBACK_ARTICLE + url;
      else if (version) url = FEEDBACK_ARTICLE + '?query=' + version.key;
      else url = SECTION_INDEX;
   }

   const first = await fetchHtml(url);
   let firstDoc = null;
   let firstError = null;
   if (first.ok) {
      // A search page can answer 200 without any changelog. That is a failure
      // too, so the mirror still gets a chance.
      try {
         firstDoc = parseDoc(first.text);
      } catch (error) {
         firstError = error;
      }
   }
   if (firstDoc) {
      if (version) writeCache(version.key, firstDoc, url);
      return { doc: firstDoc, source: url, note: '' };
   }

   if (!settings.allowMirror || !version) {
      if (firstError) throw firstError;
      throw new Error(
         failureText(first) + ' — use a version number (for example 26.70) or --file=PATH with a saved page',
      );
   }

   const mirror = MIRROR + version.key;
   const second = await fetchHtml(mirror);
   if (!second.ok) {
      throw new Error(
         failureText(first) + (firstError ? ' (not a changelog)' : '') + ' and mirror ' + failureText(second) + ' — use --file=PATH',
      );
   }
   const doc = parseDoc(second.text);
   writeCache(version.key, doc, mirror);
   return {
      doc,
      source: mirror,
      note:
         (firstError
            ? 'feedback.minecraft.net answered ' + failureText(first) + ' without a changelog'
            : 'feedback.minecraft.net blocks bots (' + failureText(first) + ')') + '; reading the mirror instead',
   };
}

/* ---------- output ---------- */

/**
 * Print the top-level section list.
 * @param {Doc} doc
 * @returns {void}
 */
function printSections(doc) {
   console.log('== ' + doc.title);
   topSections(doc).forEach((section, index) => {
      const count = doc.sections.filter((s) => s.level === 3 && parentOf(doc, s) === section).length;
      console.log('  ' + (index + 1) + '. ' + section.title + '  [' + count + ' subsections]');
   });
}

/**
 * Print one section: its heading, subheadings and lines.
 * @param {Doc} doc
 * @param {string} name  Number or part of the title.
 * @returns {number} exit code
 */
function printSection(doc, name) {
   const wanted = name.toLowerCase();
   const top = topSections(doc);
   let target = /^\d+$/.test(wanted) ? top[Number(wanted) - 1] || null : null;
   if (!target) target = doc.sections.find((s) => s.title.toLowerCase().includes(wanted)) || null;
   if (!target) {
      console.error('Section not found: ' + name + ' — run --sections to list them');
      return 1;
   }

   const start = doc.sections.indexOf(target);
   let end = doc.sections.length;
   for (let index = start + 1; index < doc.sections.length; index++) {
      if (doc.sections[index].level <= target.level) {
         end = index;
         break;
      }
   }

   console.log('== ' + doc.title + ' — ' + target.title);
   for (let index = start; index < end; index++) {
      const section = doc.sections[index];
      const pad = '  '.repeat(Math.max(0, section.level - target.level));
      console.log('\n' + pad + '#'.repeat(section.level) + ' ' + section.title);
      for (const line of section.lines) console.log(pad + '  ' + line);
   }
   return 0;
}

/**
 * Print every line that contains the text.
 * @param {Doc} doc
 * @param {string} needle
 * @returns {number} exit code, 1 when nothing matched
 */
function printGrep(doc, needle) {
   const wanted = needle.toLowerCase();
   const hits = doc.sections.flatMap((section) =>
      section.lines.filter((line) => line.toLowerCase().includes(wanted)).map((line) => [section.title, line]),
   );
   if (!hits.length) {
      console.error('No match for: ' + needle);
      return 1;
   }
   for (const [title, line] of hits) console.log('[' + title + '] ' + line);
   return 0;
}

/**
 * List cache files. A damaged file is reported, not fatal.
 * @returns {number} exit code
 */
function listCache() {
   if (!fs.existsSync(CACHE_DIR)) {
      console.log('No cache yet: ' + CACHE_DIR);
      return 0;
   }
   const files = fs.readdirSync(CACHE_DIR).filter((name) => name.endsWith('.json')).sort();
   if (!files.length) {
      console.log('No cache yet: ' + CACHE_DIR);
      return 0;
   }

   console.log('Cached changelogs (' + CACHE_DIR + '):');
   let skipped = 0;
   for (const name of files) {
      const file = path.join(CACHE_DIR, name);
      try {
         const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
         const size = (fs.statSync(file).size / 1024).toFixed(1);
         const headings = Array.isArray(raw.sections) ? raw.sections.length : 0;
         console.log('  ' + (raw.version || name) + '  ' + (raw.title || '') + '  [' + headings + ' headings, ' + size + ' KB]');
      } catch {
         skipped++;
         console.log('  ' + name + '  (damaged, skipped)');
      }
   }
   if (skipped) console.log('  ' + skipped + ' file(s) skipped — rerun the version with --refresh');
   return 0;
}

/* ---------- main ---------- */

/**
 * Run the command line.
 * @param {string[]} argv arguments after the script name
 * @returns {Promise<number>} exit code
 */
async function main(argv) {
   const has = (flag) => argv.includes(flag);
   const valueOf = (name) => {
      const prefix = '--' + name + '=';
      const hit = argv.find((arg) => arg.startsWith(prefix));
      return hit === undefined ? null : hit.slice(prefix.length);
   };
   const positional = argv.find((arg) => !arg.startsWith('--')) ?? null;

   if (has('--help')) {
      console.log(HELP);
      return 0;
   }
   if (has('--list')) return listCache();

   /** @type {string|null} */
   const sectionName = valueOf('section');
   if (sectionName === '' || (sectionName === null && has('--section'))) {
      console.error('--section needs a name or a number, as --section=NAME');
      return 2;
   }
   const grep = valueOf('grep');
   if (grep === '' || (grep === null && has('--grep'))) {
      console.error('--grep needs text, as --grep=TEXT');
      return 2;
   }

   const fileArg = valueOf('file');
   if (fileArg === '' || (fileArg !== null && !fs.existsSync(fileArg))) {
      console.error('File not found: ' + (fileArg || '(empty --file)'));
      return 2;
   }
   if (fileArg === null && positional && !/^https?:\/\//i.test(positional) && /[\\/]|\.html?$/i.test(positional) && !fs.existsSync(positional)) {
      console.error('File not found: ' + positional);
      return 2;
   }

   const loaded = await loadDoc(fileArg ?? positional, {
      allowMirror: !has('--no-mirror'),
      refresh: has('--refresh'),
   });
   // Notes go to stderr, so --json output stays valid JSON.
   if (loaded.note) console.error('[note] ' + loaded.note + '\n[source] ' + loaded.source + '\n');

   if (has('--json')) {
      console.log(JSON.stringify({ title: loaded.doc.title, sections: loaded.doc.sections }, null, 2));
      return 0;
   }
   // --sections always wins, then --section, then --grep.
   if (has('--sections')) {
      printSections(loaded.doc);
      return 0;
   }
   if (sectionName !== null) return printSection(loaded.doc, sectionName);
   if (grep !== null) return printGrep(loaded.doc, grep);
   printSections(loaded.doc);
   return 0;
}

if (require.main === module) {
   // process.exitCode, not process.exit(), so piped output is fully written.
   main(process.argv.slice(2)).then(
      (code) => {
         process.exitCode = code;
      },
      (error) => {
         console.error('Error: ' + (error && error.message ? error.message : error));
         process.exitCode = 1;
      },
   );
}

module.exports = {
   decodeEntities,
   toPlainText,
   toLines,
   toText,
   articleBody,
   divEnd,
   parseDoc,
   parseVersion,
   topSections,
};
