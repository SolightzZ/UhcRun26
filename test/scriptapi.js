#!/usr/bin/env node
'use strict';

/**
 * @file Read the JaylyDev Minecraft Script API docs, offline-friendly.
 *
 *   node test/scriptapi.js                          list modules
 *   node test/scriptapi.js --search=teleport        search all symbols
 *   node test/scriptapi.js Player                   class members
 *   node test/scriptapi.js Player.teleport          one member: signature, docs, code
 *   node test/scriptapi.js --module=server-ui       list one module page
 *   node test/scriptapi.js Player --code            only code examples
 *
 * Files go to test/scriptapi-data/modules/<module>/, one folder per kind:
 *   E/ enum, C/ class, I/ interface, V/ variable, F/ function, T/ type alias
 * Beta pages get a "-beta" name, for example C/ActionFormData-beta.json.
 *
 * @typedef {Object} Member   One member of a class or module page.
 * @property {string} name
 * @property {string} id
 * @property {string} url
 * @property {string[]} signatures
 * @property {string[]} tags
 * @property {string[]} flags
 * @property {string[]} comments
 * @property {{name: string, doc: string}[]} params
 * @property {string} returns
 * @property {string[]} examples
 *
 * @typedef {Object} Group    Members that share a heading, such as Methods.
 * @property {string} name
 * @property {Member[]} members
 *
 * @typedef {Object} Page     One parsed docs page.
 * @property {string} title
 * @property {string} doc
 * @property {{name: string, code: string}[]} examples
 * @property {Group[]} groups
 *
 * @typedef {Object} IndexRow One symbol in the docs index.
 * @property {string} name
 * @property {number} kind
 * @property {string} parent
 * @property {string} url
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BASE = 'https://jaylydev.github.io/scriptapi-docs/latest/';
const DATA_DIR = path.join(__dirname, 'scriptapi-data');
const MODULE_DIR = path.join(DATA_DIR, 'modules');
const INDEX_FILE = path.join(DATA_DIR, 'index.json');
const GROUP_LETTER = {
   Modules: 'M',
   Namespaces: 'N',
   Enumerations: 'E',
   Classes: 'C',
   Interfaces: 'I',
   Variables: 'V',
   Functions: 'F',
   'Type Aliases': 'T',
};
const URL_LETTER = { classes: 'C', interfaces: 'I', enums: 'E', variables: 'V', functions: 'F', 'type-aliases': 'T' };
const UA =
   'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const FETCH_TIMEOUT_MS = 20_000;
const FETCH_RETRIES = 1;
const DEFAULT_SEARCH_LIMIT = 40;

/** kind numbers used by the docs search index */
const KIND_ID = {
   MODULE: 2,
   ENUM: 8,
   VARIABLE: 32,
   FUNCTION: 64,
   CLASS: 128,
   INTERFACE: 256,
   TYPE: 2097152,
};
const CONTAINER_KINDS = [KIND_ID.CLASS, KIND_ID.INTERFACE, KIND_ID.ENUM, KIND_ID.VARIABLE, KIND_ID.FUNCTION, KIND_ID.TYPE];

const KIND = {
   2: 'module',
   4: 'namespace',
   8: 'enum',
   16: 'enum member',
   32: 'variable',
   64: 'function',
   128: 'class',
   256: 'interface',
   512: 'constructor',
   1024: 'property',
   2048: 'method',
   4096: 'call',
   8192: 'index',
   262144: 'accessor',
   2097152: 'type',
   4194304: 'reference',
};

const HELP = [
   'Usage: node test/scriptapi.js [target] [options]',
   '',
   '  (none)             list modules',
   '  Player             class members',
   '  Player.teleport    one member with docs and code',
   '  @minecraft/server  module page',
   '',
   '  --search=TEXT      search all symbols',
   '  --limit=N          most search hits to show (default 40)',
   '  --module=NAME      module page (server, server-ui, math, ...)',
   '  --member=NAME      one member of the target class',
   '  --beta             read the beta page (URL ends with -1.html)',
   '  --code             only code examples',
   '  --json             JSON output',
   '  --all              save every module page + symbol list',
   '  --deep[=MODULE]    save the full page of every symbol',
   '  --refresh          download again',
   '  --list             local cache',
   '  --help             this text',
].join('\n');

function decode(text) {
   return text
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

/** HTML to one line of text. */
function text(html) {
   return decode(
      html
         .replace(/<svg[\s\S]*?<\/svg>/gi, '')
         .replace(/<a[^>]*class="tsd-anchor-icon"[^>]*>[\s\S]*?<\/a>/gi, '')
         .replace(/<[^>]+>/g, ''),
   )
      .replace(/\s+/g, ' ')
      .trim();
}

/** HTML to code text that keeps line breaks and indentation. */
function code(html) {
   return decode(
      html
         .replace(/<svg[\s\S]*?<\/svg>/gi, '')
         .replace(/<br\s*\/?>/gi, '\n')
         .replace(/<[^>]+>/g, ''),
   )
      .replace(/\r/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
}

/**
 * Fetch one docs page, with a timeout and one retry. The docs server returns
 * 503 now and then, and a retry usually works.
 * @param {string} url
 * @returns {Promise<string>} page HTML
 */
async function fetchPage(url) {
   let lastError = null;
   for (let attempt = 0; attempt <= FETCH_RETRIES; attempt++) {
      try {
         const response = await fetch(url, {
            headers: { 'user-agent': UA },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
         });
         if (!response.ok) throw new Error('HTTP ' + response.status + ' — ' + url);
         return await response.text();
      } catch (error) {
         lastError = error;
         if (attempt < FETCH_RETRIES) await new Promise((resolve) => setTimeout(resolve, 400));
      }
   }
   throw lastError;
}

/**
 * Read a JSON file. Returns null when the file is missing or damaged, so one
 * bad cache file never stops the command.
 * @param {string} file
 * @returns {any|null}
 */
function readJson(file) {
   try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
   } catch {
      return null;
   }
}

/* ---------- index ---------- */

async function loadIndex(refresh) {
   if (!refresh) {
      const saved = readJson(INDEX_FILE);
      if (saved && Array.isArray(saved.rows)) return saved;
   }
   const raw = await fetchPage(BASE + 'assets/search.js');
   const match = raw.match(/window\.searchData = "([^"]+)"/);
   if (!match) throw new Error('search.js has no searchData');
   const json = JSON.parse(zlib.inflateSync(Buffer.from(match[1], 'base64')).toString('utf8'));
   const rows = json.rows.map((r) => ({ name: r.name, kind: r.kind, parent: r.parent || '', url: r.url || '' }));
   const fetchedAt = new Date().toISOString();
   fs.mkdirSync(DATA_DIR, { recursive: true });
   fs.writeFileSync(INDEX_FILE, JSON.stringify({ source: BASE + 'assets/search.js', fetchedAt, count: rows.length, rows }, null, 1));
   return { rows, fetchedAt };
}

function searchSymbols(rows, needle, limit = 40) {
   const want = needle.toLowerCase();
   return rows
      .filter((r) => r.name.toLowerCase().includes(want) || (r.parent || '').toLowerCase().includes(want))
      .sort((a, b) => {
         const exact = (r) => (r.name.toLowerCase() === want ? 0 : 1);
         if (exact(a) !== exact(b)) return exact(a) - exact(b);
         return a.name.length - b.name.length;
      })
      .slice(0, limit);
}

const isBetaPage = (row) => /-1\.html$/.test(row.url);

/** Docs ship a stable page and a beta page ("-1") for the same symbol. */
function chooseRow(list, wantBeta) {
   if (!list.length) return null;
   if (wantBeta) return list.find(isBetaPage) || list[0];
   return list.find((r) => !isBetaPage(r)) || list[0];
}

/**
 * Find the index row for a name such as "Player" or "@minecraft/server".
 * @param {IndexRow[]} rows
 * @param {string} target
 * @param {boolean} wantBeta
 * @param {string|null} memberOverride  from --member
 * @returns {{row: IndexRow, member: string|null}|null}
 */
function resolveTarget(rows, target, wantBeta, memberOverride = null) {
   const want = target.toLowerCase();
   const named = (kind) => rows.filter((r) => r.name.toLowerCase() === want && r.kind === kind && !r.url.includes('#'));

   const moduleRow =
      chooseRow(named(KIND_ID.MODULE), wantBeta) ||
      chooseRow(rows.filter((r) => r.kind === KIND_ID.MODULE && r.name === '@minecraft/' + want), wantBeta);
   if (moduleRow) return { row: moduleRow, member: null };

   const [namePart, memberPart] = target.split('.');
   const member = memberPart || memberOverride;
   const base = (namePart || target).toLowerCase();

   for (const kind of CONTAINER_KINDS) {
      const hit = chooseRow(rows.filter((r) => r.name.toLowerCase() === base && r.kind === kind && !r.url.includes('#')), wantBeta);
      if (hit) return { row: hit, member };
   }
   const loose = chooseRow(rows.filter((r) => !r.url.includes('#') && r.name.toLowerCase() === base), wantBeta);
   return loose ? { row: loose, member } : null;
}

/* ---------- page parsing ---------- */

/** Summary list entries: <dt class="tsd-member-summary" id="..."><a href="...">Name</a>. */
function parseSummaries(chunk) {
   return [...chunk.matchAll(/<dt class="tsd-member-summary([^"]*)" id="([^"]*)">([\s\S]*?)<\/dt>/g)].map((m) => {
      const link = m[3].match(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      return {
         id: m[2],
         name: link ? text(link[2]) : m[2],
         url: link ? link[1] : '',
         tags: [],
         flags: m[1].split(/\s+/).filter(Boolean).map((f) => f.replace('tsd-is-', '')),
         signatures: [],
         comments: [],
         params: [],
         returns: '',
         examples: [],
      };
   });
}

/** Split a block into member blocks by the opening tag of each sibling. */
function splitMembers(block) {
   const starts = [];
   const re = /<section class="tsd-panel tsd-member[^"]*"/gi;
   let hit;
   while ((hit = re.exec(block))) starts.push(hit.index);
   return starts.map((start, i) => block.slice(start, i + 1 < starts.length ? starts[i + 1] : block.length));
}

/** Read a member section into plain data. */
function parseMember(block) {
   const flags = (block.match(/class="tsd-panel tsd-member([^"]*)"/) || [, ''])[1];
   const id = (block.match(/<h3[^>]*id="([^"]+)"/) || [, ''])[1];
   const tags = [...block.matchAll(/<code class="tsd-tag">([\s\S]*?)<\/code>/g)]
      .map((m) => text(m[1]))
      .filter((t) => !/^optional$/i.test(t));
   const nameHtml = (block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/) || [, ''])[1];
   const name = text(nameHtml.replace(/<code class="tsd-tag">[\s\S]*?<\/code>/g, '')) || id;

   const signatures = [...block.matchAll(/<div class="tsd-signature[^"]*"[^>]*>([\s\S]*?)<\/div>/g)].map((m) =>
      text(m[1]).replace(/\s+([(),:<>?\[\]|])/g, '$1'),
   );

   // Description region: after the parameter list, or the whole description.
   const returnsAt = block.indexOf('tsd-returns-title');
   const descAt = block.indexOf('tsd-description');
   const region = block.slice(returnsAt >= 0 ? returnsAt : descAt >= 0 ? descAt : 0);

   const comments = [];
   const tagRe = /<h4[^>]*>([\s\S]*?)<\/h4>|<p[^>]*>([\s\S]*?)<\/p>/g;
   let tagHit;
   let label = '';
   let inExample = false;
   while ((tagHit = tagRe.exec(region))) {
      if (tagHit[1] !== undefined) {
         const heading = text(tagHit[1]);
         inExample = /^example/i.test(heading);
         label = /^returns$/i.test(heading) ? '' : heading;
         continue;
      }
      if (inExample) continue;
      const body = text(tagHit[2]);
      if (!body || body === 'Copy') continue;
      comments.push(label ? label + ': ' + body : body);
   }

   const paramList = (block.match(/<ul class="tsd-parameter-list">([\s\S]*?)<\/ul>/) || [, ''])[1];
   const params = [...paramList.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => {
      const cut = m[1].indexOf('<div class="tsd-comment');
      const head = cut >= 0 ? m[1].slice(0, cut) : m[1];
      const doc = cut >= 0 ? text(m[1].slice(cut)) : '';
      return { name: text(head.replace(/<code class="tsd-tag">[\s\S]*?<\/code>/g, '')), doc };
   });

   const returns = (block.match(/<h4 class="tsd-returns-title">([\s\S]*?)<\/h4>/) || [, ''])[1];
   const examples = [...block.matchAll(/<pre>([\s\S]*?)<\/pre>/g)]
      .map((m) => code(m[1]).replace(/\n?Copy\s*$/, '').trim())
      .filter(Boolean);

   return {
      id,
      name,
      tags,
      flags: flags
         .split(/\s+/)
         .filter(Boolean)
         .map((f) => f.replace('tsd-is-', '')),
      signatures,
      comments,
      params,
      returns: returns ? text(returns).replace(/^Returns\s*/i, '') : '',
      examples,
   };
}

function parsePage(html) {
   const titleHtml = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [, ''])[1];
   const title = text(titleHtml.replace(/<code class="tsd-tag">[\s\S]*?<\/code>/g, ''));

   // Top comment panel: description text plus "Example: name" and "Source" blocks.
   const panelStart = html.indexOf('class="tsd-panel tsd-comment"');
   const panelEnd = panelStart >= 0 ? html.indexOf('</section>', panelStart) : -1;
   const panel = panelStart >= 0 && panelEnd > panelStart ? html.slice(panelStart, panelEnd) : '';
   const pageComment = panel ? (panel.match(/<div class="tsd-comment tsd-typography">([\s\S]*?)<\/div>/) || [, ''])[1] : '';
   const examples = [];
   const exampleRe = /<h4[^>]*>([\s\S]*?)<\/h4>\s*<pre>([\s\S]*?)<\/pre>/g;
   let exHit;
   while ((exHit = exampleRe.exec(panel))) {
      const name = text(exHit[1]);
      const body = code(exHit[2]).replace(/\n?Copy\s*$/, '').trim();
      if (name && body) examples.push({ name, code: body });
   }
   const groups = [];
   const groupRe = /<details class="tsd-panel-group tsd-member-group[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>/gi;
   const groupStarts = [];
   let m;
   while ((m = groupRe.exec(html))) groupStarts.push({ name: text(m[1]), at: m.index });

   for (let i = 0; i < groupStarts.length; i++) {
      const from = groupStarts[i].at;
      const to = i + 1 < groupStarts.length ? groupStarts[i + 1].at : html.length;
      const chunk = html.slice(from, to);
      const members = splitMembers(chunk).map(parseMember);
      groups.push({ name: groupStarts[i].name, members: members.length ? members : parseSummaries(chunk) });
   }
   if (!groups.length) {
      const members = splitMembers(html).map(parseMember).filter((m) => m.name);
      if (members.length) groups.push({ name: 'Entries', members });
   }
   return { title, doc: pageComment ? text(pageComment) : '', examples, groups };
}

/** Cached files leave out empty fields, so fill them back in. */
function normalizePage(page) {
   page.doc = page.doc || '';
   page.examples = (page.examples || []).map((e) => (typeof e === 'string' ? { name: 'Example', code: e } : e));
   page.groups = (page.groups || []).map((g) => ({
      name: g.name,
      members: (g.members || []).map((m) => ({
         name: m.name || m.id || '',
         id: m.id || '',
         url: m.url || '',
         signatures: m.signatures || [],
         tags: m.tags || [],
         flags: m.flags || [],
         comments: m.comments || [],
         params: m.params || [],
         returns: m.returns || '',
         examples: m.examples || [],
      })),
   }));
   return page;
}

const safeName = (name) => name.replace(/[^\w.-]+/g, '_');

/** modules/_minecraft_server-ui-1.html -> { module: 'server-ui', beta: true } */
function parseModuleUrl(url) {
   const m = url.match(/^modules\/_minecraft_([\w-]+?)(-1)?\.html$/);
   return m ? { module: m[1], beta: Boolean(m[2]) } : null;
}

/** classes/_minecraft_server.Player-1.html -> { letter: 'C', module: 'server', name: 'Player', beta } */
function parsePageUrl(url) {
   const m = url.match(/^(classes|interfaces|enums|variables|functions|type-aliases)\/_minecraft_([\w-]+?)\.([\w-]+?)(-1)?\.html$/);
   if (!m) return null;
   return { letter: URL_LETTER[m[1]] || 'X', module: m[2], name: m[3], beta: Boolean(m[4]) };
}

/** Where a page is saved in test/scriptapi-data/modules. */
function pageFile(relUrl) {
   const mod = parseModuleUrl(relUrl);
   if (mod) return path.join(MODULE_DIR, mod.module, mod.beta ? 'module-beta.json' : 'module.json');
   const sym = parsePageUrl(relUrl);
   if (sym) {
      return path.join(MODULE_DIR, sym.module, sym.letter, safeName(sym.name) + (sym.beta ? '-beta' : '') + '.json');
   }
   return path.join(DATA_DIR, relUrl.replace(/[^\w.-]+/g, '_') + '.json');
}

function compactMember(m) {
   const out = { name: m.name, id: m.id };
   if (m.url) out.url = m.url;
   if (m.signatures.length) out.signatures = m.signatures;
   if (m.tags.length) out.tags = m.tags;
   if (m.flags.length) out.flags = m.flags;
   if (m.comments.length) out.comments = m.comments;
   if (m.params.length) out.params = m.params;
   if (m.returns) out.returns = m.returns;
   if (m.examples.length) out.examples = m.examples;
   return out;
}

/** One file per symbol, grouped by kind folder inside the module folder. */
function savePage(page, relUrl) {
   const fetchedAt = page.fetchedAt || new Date().toISOString();
   const sym = parsePageUrl(relUrl);

   if (sym) {
      const file = pageFile(relUrl);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
         file,
         JSON.stringify(
            {
               title: page.title,
               url: relUrl,
               fetchedAt,
               beta: sym.beta,
               doc: page.doc || '',
               examples: page.examples || [],
               groups: page.groups.map((g) => ({ name: g.name, members: g.members.map(compactMember) })),
            },
            null,
            1,
         ),
      );
      return file;
   }

   if (parseModuleUrl(relUrl)) {
      const file = pageFile(relUrl);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const groups = page.groups.map((g) => ({
         name: g.name,
         letter: GROUP_LETTER[g.name] || 'X',
         members: g.members.map((m) => {
            const out = { name: m.name, url: (m.url || '').replace(/^\.\.\//, '') };
            if (m.flags.length) out.flags = m.flags;
            return out;
         }),
      }));
      fs.writeFileSync(
         file,
         JSON.stringify(
            { title: page.title, url: relUrl, fetchedAt, doc: page.doc, examples: page.examples || [], groups },
            null,
            1,
         ),
      );
      // One small file per symbol listed on the module page.
      const beta = Boolean(parseModuleUrl(relUrl)?.beta);
      for (const group of page.groups) {
         const letter = GROUP_LETTER[group.name] || 'X';
         for (const member of group.members) {
            if (!member.name) continue;
            const entryFile = path.join(path.dirname(file), letter, safeName(member.name) + (beta ? '-beta' : '') + '.json');
            fs.mkdirSync(path.dirname(entryFile), { recursive: true });
            const entry = { name: member.name, url: (member.url || '').replace(/^\.\.\//, ''), fetchedAt };
            if (member.flags.length) entry.flags = member.flags;
            fs.writeFileSync(entryFile, JSON.stringify(entry, null, 1));
         }
      }
      return file;
   }

   const file = pageFile(relUrl);
   fs.mkdirSync(path.dirname(file), { recursive: true });
   fs.writeFileSync(file, JSON.stringify({ title: page.title, url: relUrl, fetchedAt, doc: page.doc }, null, 1));
   return file;
}

/**
 * Read a page from the cache, or download and save it.
 * @param {string} relUrl page path such as classes/_minecraft_server.Player.html
 * @param {boolean} refresh
 * @returns {Promise<Page>}
 */
async function loadPage(relUrl, refresh) {
   const file = pageFile(relUrl);
   if (!refresh) {
      const saved = readJson(file);
      if (saved && Array.isArray(saved.groups) && saved.groups.every((g) => Array.isArray(g.members))) {
         return normalizePage(saved);
      }
   }
   const page = parsePage(await fetchPage(BASE + relUrl));
   page.url = relUrl;
   page.fetchedAt = new Date().toISOString();
   savePage(page, relUrl);
   return normalizePage(page);
}

/** Save the full page (members, docs, code) for every symbol of a module. */
/**
 * Run tasks with a fixed concurrency, so the docs server is not flooded.
 * @param {Array<() => Promise<void>>} tasks
 * @param {number} limit
 * @returns {Promise<void>}
 */
async function runLimited(tasks, limit) {
   for (let index = 0; index < tasks.length; index += limit) {
      await Promise.all(tasks.slice(index, index + limit).map((task) => task()));
   }
}

/**
 * Save the full page of every symbol in one module, or in all modules.
 * @param {string|null} moduleFilter
 * @param {boolean} refresh
 * @returns {Promise<number>} exit code
 */
async function deepSave(moduleFilter, refresh) {
   if (!fs.existsSync(MODULE_DIR)) {
      console.error('No module files yet. Run --all first.');
      return 1;
   }
   const names = fs
      .readdirSync(MODULE_DIR)
      .filter((name) => fs.statSync(path.join(MODULE_DIR, name)).isDirectory())
      .filter((name) => !moduleFilter || name === moduleFilter);
   if (!names.length) {
      console.error('Module not found: ' + moduleFilter);
      return 1;
   }

   let total = 0;
   for (const name of names) {
      const dir = path.join(MODULE_DIR, name);
      const urls = [];
      for (const file of ['module.json', 'module-beta.json']) {
         const data = readJson(path.join(dir, file));
         for (const group of (data && data.groups) || []) {
            for (const member of group.members || []) {
               if (member.url && !member.url.includes('#')) urls.push(member.url);
            }
         }
      }
      const unique = [...new Set(urls)];
      const tasks = unique.map((url) => () =>
         loadPage(url, refresh).catch((error) => console.error('  ' + url + ' — ' + error.message)),
      );
      await runLimited(tasks, 5);
      total += unique.length;
      console.log('  ' + name + ' — ' + unique.length + ' page(s)');
   }
   console.log('Saved full pages for ' + total + ' symbol(s)');
   return 0;
}

/** Download every module page listed in modules.html. */
async function saveAllModules(refresh) {
   const html = await fetchPage(BASE + 'modules.html');
   const links = [...new Set([...html.matchAll(/href="(modules\/_minecraft_[\w-]+\.html)"/g)].map((m) => m[1]))];
   savePage(parsePage(html), 'modules.html');
   for (const relUrl of links) {
      try {
         const page = await loadPage(relUrl, refresh);
         const groups = page.groups.map((g) => g.name + ':' + g.members.length).join(', ');
         console.log('  ' + relUrl + ' — ' + page.title + ' [' + groups + ']');
      } catch (error) {
         console.error('  ' + relUrl + ' — ' + error.message);
      }
   }
   console.log('Saved ' + links.length + ' module page(s) under ' + path.relative(process.cwd(), MODULE_DIR));
}

/* ---------- output ---------- */

function printMemberList(page, onlyCode) {
   console.log('== ' + page.title + (page.doc ? '\n   ' + page.doc : ''));
   if (page.examples.length) {
      console.log('\n# Examples (' + page.examples.length + ')');
      for (const ex of page.examples) {
         if (!onlyCode) {
            console.log('  ' + ex.name);
            continue;
         }
         console.log('\n  ' + ex.name + '\n' + ex.code.replace(/^/gm, '    '));
      }
   }
   for (const group of page.groups) {
      if (!group.members.length) continue;
      const rows = [];
      for (const member of group.members) {
         const marks = member.flags.filter((f) => ['beta', 'private', 'static', 'deprecated'].includes(f));
         const markText = marks.length ? ' [' + marks.join(', ') + ']' : '';
         if (onlyCode) {
            if (!member.examples.length) continue;
            rows.push(member.name + markText);
            for (const ex of member.examples) rows.push(ex.replace(/^/gm, '    '));
            continue;
         }
         const sig = (member.signatures[0] || '').trim();
         const rest = sig && sig.toLowerCase().startsWith(member.name.toLowerCase()) ? sig.slice(member.name.length) : sig;
         rows.push(member.name + (rest ? '  ' + rest.slice(0, 160) : '') + markText);
      }
      if (!rows.length) continue;
      console.log('\n# ' + group.name + ' (' + group.members.length + ')');
      for (const row of rows) console.log((row.startsWith('    ') ? '' : '  ') + row);
   }
}

/**
 * Print one member: signatures, docs, parameters, return value, examples.
 * @param {Page} page
 * @param {string} name
 * @returns {number} exit code
 */
function printMember(page, name) {
   const want = name.toLowerCase();
   const all = page.groups.flatMap((g) => g.members.map((m) => ({ group: g.name, member: m })));
   const hit = all.find((x) => x.member.name.toLowerCase() === want || x.member.id === want);
   if (!hit) {
      const near = all.filter((x) => x.member.name.toLowerCase().includes(want)).slice(0, 12);
      console.error('Member not found: ' + name);
      if (near.length) console.error('Try: ' + near.map((x) => x.member.name).join(', '));
      return 1;
   }
   const { group, member } = hit;
   console.log('== ' + page.title + '.' + member.name + '  [' + group + ']');
   for (const sig of member.signatures) console.log('  ' + sig);
   if (member.tags.length) console.log('  tags: ' + member.tags.join(', '));
   if (member.flags.length) console.log('  flags: ' + member.flags.join(', '));
   for (const line of member.comments) console.log('\n  ' + line);
   if (member.params.length) {
      console.log('\n  Parameters:');
      for (const p of member.params) console.log('    ' + (p.doc ? p.name + ' — ' + p.doc : p.name));
   }
   if (member.returns) console.log('\n  Returns: ' + member.returns);
   for (const ex of member.examples) console.log('\n  Example:\n' + ex.replace(/^/gm, '    '));
   return 0;
}

/**
 * Print the module list page as one line per member.
 * @param {Page} page
 * @returns {void}
 */
function printModulePage(page) {
   console.log('== ' + page.title);
   for (const group of page.groups) {
      for (const member of group.members) {
         const doc = member.comments[0] ? '  — ' + member.comments[0].slice(0, 100) : '';
         console.log('  ' + member.name + doc);
      }
   }
}

/**
 * Say so when the page type is not the one the user asked for.
 * @param {IndexRow} row
 * @param {boolean} wantBeta
 * @returns {void}
 */
function warnPageType(row, wantBeta) {
   if (wantBeta && !isBetaPage(row)) console.error('[note] no beta page for this symbol; showing stable');
   else if (!wantBeta && isBetaPage(row)) console.error('[note] no stable page for this symbol; showing beta');
}

function countFiles(dir) {
   const out = {};
   if (!fs.existsSync(dir)) return out;
   for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) {
         out[name] = fs.readdirSync(full).filter((f) => f.endsWith('.json')).length;
      }
   }
   return out;
}

/**
 * Print the cache summary. A damaged file is reported, not fatal.
 * @returns {number} exit code
 */
function listCache() {
   if (!fs.existsSync(DATA_DIR)) {
      console.log('No cache yet: ' + DATA_DIR);
      return 0;
   }
   const index = readJson(INDEX_FILE);
   if (index && Array.isArray(index.rows)) {
      console.log('Index: ' + index.rows.length + ' symbols, ' + String(index.fetchedAt || '').slice(0, 10));
   } else {
      console.log('Index: not saved' + (fs.existsSync(INDEX_FILE) ? ' (damaged, run --refresh)' : ''));
   }
   if (!fs.existsSync(MODULE_DIR)) {
      console.log('Modules: none');
      return 0;
   }
   const modules = fs.readdirSync(MODULE_DIR).sort();
   console.log('Modules (' + modules.length + '):');
   for (const name of modules) {
      const dir = path.join(MODULE_DIR, name);
      const hasModule = fs.existsSync(path.join(dir, 'module.json'));
      const hasBeta = fs.existsSync(path.join(dir, 'module-beta.json'));
      const counts = countFiles(dir);
      const parts = Object.keys(counts)
         .sort()
         .map((k) => k + ':' + counts[k]);
      console.log(
         '  ' + name.padEnd(22) + (hasModule ? 'module ' : '       ') + (hasBeta ? 'beta ' : '     ') + parts.join('  '),
      );
   }
   return 0;
}

/* ---------- main ---------- */

/**
 * Read "--name=value" from the arguments. The empty string means the flag was
 * given without a value; null means it was not given at all.
 * @param {string[]} argv
 * @param {string} name
 * @returns {string|null}
 */
function valueOf(argv, name) {
   const prefix = '--' + name + '=';
   const hit = argv.find((arg) => arg.startsWith(prefix));
   return hit === undefined ? null : hit.slice(prefix.length);
}

/**
 * Run the command line.
 * @param {string[]} argv arguments after the script name
 * @returns {Promise<number>} exit code
 */
async function main(argv) {
   const has = (flag) => argv.includes(flag);
   const positional = argv.filter((arg) => !arg.startsWith('--'));

   if (has('--help')) {
      console.log(HELP);
      return 0;
   }
   if (has('--list')) return listCache();

   const refresh = has('--refresh');
   if (has('--all')) {
      console.log('Saving every module from modules.html');
      await saveAllModules(refresh);
      return 0;
   }
   const deepFilter = valueOf(argv, 'deep');
   if (has('--deep') || deepFilter !== null) return deepSave(deepFilter, refresh);

   const search = valueOf(argv, 'search');
   const limitText = valueOf(argv, 'limit');
   const memberOption = valueOf(argv, 'member');
   const target = positional[0] || valueOf(argv, 'module') || null;
   const onlyCode = has('--code');
   const wantBeta = has('--beta');

   if (search === '') {
      console.error('--search needs text');
      return 2;
   }
   if (memberOption === '') {
      console.error('--member needs a name');
      return 2;
   }
   if (memberOption !== null && !target) {
      console.error('--member needs a class, for example Player.teleport');
      return 2;
   }

   let limit = DEFAULT_SEARCH_LIMIT;
   if (limitText !== null) {
      limit = Number(limitText);
      if (!Number.isInteger(limit) || limit < 1) {
         console.error('Invalid --limit: use a whole number of 1 or more, got "' + limitText + '"');
         return 2;
      }
   }

   if (search !== null) {
      const index = await loadIndex(refresh);
      const hits = searchSymbols(index.rows, search, Infinity);
      const stamp = index.fetchedAt ? ' (index ' + index.fetchedAt.slice(0, 10) + ')' : '';
      console.log('Search "' + search + '" — ' + hits.length + ' hit(s)' + stamp);
      for (const row of hits.slice(0, limit)) {
         const kind = String(KIND[row.kind] || row.kind).padEnd(10);
         console.log('  ' + kind + ' ' + row.name.padEnd(34) + (row.parent || '') + (row.url ? '  ' + row.url : ''));
      }
      if (hits.length > limit) console.log('  showing first ' + limit + ' — use --limit=N for more');
      return 0;
   }

   if (!target) {
      printModulePage(await loadPage('modules.html', refresh));
      return 0;
   }

   const { rows } = await loadIndex(refresh);

   // A page path or a full URL: read that page directly (stable or beta).
   if (/\.html/i.test(target)) {
      const clean = target
         .replace(/^https?:\/\/[^/]+\/scriptapi-docs\/latest\//i, '')
         .replace(/^\/+/, '')
         .split('#');
      const page = await loadPage(clean[0], refresh);
      if (has('--json')) {
         console.log(JSON.stringify(page, null, 2));
         return 0;
      }
      const member = clean[1] || memberOption;
      return member ? printMember(page, member) : (printMemberList(page, onlyCode), 0);
   }

   let clean = target;
   let memberFromDot = null;
   if (memberOption === null && target.includes('.')) {
      const dot = target.indexOf('.');
      clean = target.slice(0, dot);
      memberFromDot = target.slice(dot + 1);
   }

   const found = resolveTarget(rows, clean, wantBeta, memberOption);
   if (!found) {
      const near = searchSymbols(rows, clean, 10);
      console.error('Not found: ' + target);
      if (near.length) console.error('Try: ' + near.map((r) => r.name + ' (' + (KIND[r.kind] || r.kind) + ')').join(', '));
      return 1;
   }

   const member = memberFromDot || memberOption;
   if (member && found.row.kind === KIND_ID.MODULE) {
      console.error('--member needs a class, for example Player.' + member);
      return 2;
   }

   warnPageType(found.row, wantBeta);
   const page = await loadPage(found.row.url, refresh);
   if (has('--json')) {
      console.log(JSON.stringify(page, null, 2));
      return 0;
   }
   if (member) return printMember(page, member);
   printMemberList(page, onlyCode);
   return 0;
}

if (require.main === module) {
   main(process.argv.slice(2)).then(
      (code) => process.exit(code),
      (error) => {
         console.error('Error: ' + (error && error.message ? error.message : error));
         process.exit(1);
      },
   );
}

module.exports = {
   parsePage,
   parseMember,
   parseSummaries,
   normalizePage,
   parseModuleUrl,
   parsePageUrl,
   pageFile,
   searchSymbols,
   resolveTarget,
};
