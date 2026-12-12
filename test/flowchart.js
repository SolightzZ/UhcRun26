#!/usr/bin/env node
'use strict';

/**
 * @file Print a Mermaid `flowchart TD` of the addon script imports.
 *
 *   node test/flowchart.js                     all scripts, grouped by folder
 *   node test/flowchart.js --external          also show @minecraft modules
 *   node test/flowchart.js --no-groups         one flat graph
 *   node test/flowchart.js --json              print the graph data as JSON
 *   node test/flowchart.js --md                print a Markdown mermaid block
 *   node test/flowchart.js --no-save           do not write flowchart-data/
 *   node test/flowchart.js --out=chart.mmd     also write the printed text to a file
 *
 * The tool does not change the addon and it works offline. It reads
 * `behavior_packs/uhcrun-b/scripts`, finds every `import ... from './x.js'`,
 * `import './x.js'`, dynamic `import('./x.js')` and `export ... from './x.js'`,
 * resolves the path, and prints one Mermaid diagram. Paste the output into any
 * Mermaid view.
 *
 * Every run also saves the graph as `test/flowchart-data/graph.json` and a
 * Markdown page as `test/flowchart-data/flowchart.md` (the folder is in
 * `.gitignore`). The Markdown page has a ```mermaid fenced block, so the VS
 * Code Markdown preview (with its built-in Mermaid support, version 11.12.0)
 * draws the diagram directly. Open the file and press Ctrl+Shift+V to see it.
 *
 * All paths, including `--out`, resolve against the project root.
 * An unknown option or a bad combination exits with code 2.
 *
 * @typedef {Object} Options
 * @property {boolean} groups    Draw one subgraph per top-level folder.
 * @property {boolean} external  Include `@minecraft/*` imports as nodes.
 * @property {boolean} save      Write the files in test/flowchart-data/.
 * @property {boolean} json      Print the graph data instead of Mermaid text.
 * @property {boolean} md        Print a Markdown `mermaid` fenced block.
 * @property {string|null} out   File to write the printed text to; null prints only.
 */

const fs = require('node:fs');
const path = require('node:path');

// A closed pipe (for example `| head`) must end the run, not crash it.
process.stdout.on('error', (error) => {
   if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EPIPE') process.exit(0);
   throw error;
});

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS = path.join(ROOT, 'behavior_packs', 'uhcrun-b', 'scripts');
const DATA_DIR = path.join(__dirname, 'flowchart-data');
const DATA_FILE = path.join(DATA_DIR, 'graph.json');
const MD_FILE = path.join(DATA_DIR, 'flowchart.md');
const ROOT_GROUP = '(root)';
const FLAT_GROUP = '(all)';
const GROUP_ORDER = ['events', 'commands', 'features', 'plugin', 'ui', 'shared', 'constants'];

const HELP = [
   'Usage: node test/flowchart.js [options]',
   '',
   '  --external      include @minecraft/* imports as nodes',
   '  --no-groups     draw one flat graph instead of a subgraph per folder',
   '  --json          print the graph data as JSON instead of Mermaid text',
   '  --md            print a Markdown mermaid fenced block',
   '  --no-save       do not write test/flowchart-data/',
   '  --out=FILE      also write the diagram to FILE (or `--out FILE`)',
   '  --help          this text',
   '',
   'Paths with --out resolve against the project root.',
].join('\n');

/* ---------- arguments ---------- */

const VALUE_OPTIONS = new Set(['--out']);
const FLAG_OPTIONS = new Set(['--help', '--external', '--no-groups', '--json', '--md', '--no-save']);

/**
 * Read the command line.
 * @param {string[]} argv
 * @returns {{help: boolean, error: string|null, options: Options}}
 */
function parseArgs(argv) {
   /** @type {Options} */
   const options = { groups: true, external: false, save: true, json: false, md: false, out: null };
   let help = false;

   for (let index = 0; index < argv.length; index++) {
      const arg = argv[index];
      if (!arg.startsWith('--')) return { help, error: 'Unknown argument: ' + arg, options };

      const equals = arg.indexOf('=');
      const name = equals === -1 ? arg : arg.slice(0, equals);
      const value = equals === -1 ? null : arg.slice(equals + 1);

      if (FLAG_OPTIONS.has(name)) {
         if (value !== null) return { help, error: 'Option ' + name + ' does not take a value.', options };
         if (name === '--help') help = true;
         else if (name === '--external') options.external = true;
         else if (name === '--no-groups') options.groups = false;
         else if (name === '--json') options.json = true;
         else if (name === '--md') options.md = true;
         else if (name === '--no-save') options.save = false;
         continue;
      }

      if (VALUE_OPTIONS.has(name)) {
         if (value !== null) {
            if (value === '') return { help, error: 'Option ' + name + ' needs a file path.', options };
            options.out = value;
            continue;
         }
         const next = argv[index + 1];
         if (next === undefined || next.startsWith('--')) {
            return { help, error: 'Option ' + name + ' needs a file path.', options };
         }
         options.out = next;
         index++;
         continue;
      }

      return { help, error: 'Unknown option: ' + name, options };
   }

   if (options.json && options.md) return { help, error: 'Use --json or --md, not both.', options };

   return { help, error: null, options };
}

/* ---------- files ---------- */

/**
 * List every `.js` file under `dir`, sorted, with forward slashes.
 * @param {string} dir
 * @returns {string[]}
 */
function listScripts(dir) {
   const found = [];

   /** @param {string} current */
   function walk(current) {
      for (const dirent of fs.readdirSync(current, { withFileTypes: true })) {
         const full = path.join(current, dirent.name);
         if (dirent.isDirectory()) walk(full);
         else if (dirent.isFile() && dirent.name.endsWith('.js')) found.push(full);
      }
   }

   walk(dir);
   return found.sort();
}

/* ---------- lexer ---------- */

const STRING_TOKEN = '__str_';

/**
 * Replace comments with spaces and every string body with a token, so the
 * import patterns below only see executable code. A token looks like
 * `__str_3__` and maps back to the string value through `strings`.
 *
 * Regex literals are not recognised (they are rare in this repo); a `/` that
 * opens a regex is copied as normal code.
 * A template literal is masked as one string, so code inside `${...}` is not
 * scanned for imports.
 *
 * @param {string} source
 * @returns {{masked: string, strings: string[]}}
 */
function maskSource(source) {
   const strings = [];
   let masked = '';
   let index = 0;
   const length = source.length;

   /** @param {string} value @returns {string} */
   function token(value) {
      strings.push(value);
      return STRING_TOKEN + (strings.length - 1) + '__';
   }

   /** Read a quoted string or template body starting after the quote. @param {string} quote */
   function readString(quote) {
      let value = '';
      index++;
      while (index < length && source[index] !== quote) {
         if (source[index] === '\\') {
            value += source[index];
            index++;
            if (index < length) value += source[index];
            index++;
         } else if (quote !== '`' && source[index] === '\n') {
            break; // unterminated single-line string: stop at the line end
         } else {
            value += source[index];
            index++;
         }
      }
      if (index < length && source[index] === quote) index++;
      return value;
   }

   while (index < length) {
      const char = source[index];
      const next = source[index + 1];

      if (char === '/' && next === '/') {
         while (index < length && source[index] !== '\n') {
            masked += ' ';
            index++;
         }
         continue;
      }

      if (char === '/' && next === '*') {
         masked += '  ';
         index += 2;
         while (index < length && !(source[index] === '*' && source[index + 1] === '/')) {
            masked += source[index] === '\n' ? '\n' : ' ';
            index++;
         }
         if (index < length) {
            masked += '  ';
            index += 2;
         }
         continue;
      }

      if (char === '"' || char === "'") {
         const quote = char;
         masked += quote + token(readString(quote)) + quote;
         continue;
      }

      if (char === '`') {
         masked += '`' + token(readString('`')) + '`';
         continue;
      }

      masked += char;
      index++;
   }

   return { masked, strings };
}

/**
 * Read the module specifiers an ES module imports.
 * @param {string} source
 * @returns {string[]} unique specifiers, in file order
 */
function parseImports(source) {
   const { masked, strings } = maskSource(source);

   const specifiers = new Set();
   const patterns = [
      /\bimport\s+(?:[^;'"`]*?\bfrom\s*)?(['"`])([^'"`]+)\1/g,
      /\bexport\s+[^;'"`]*?\bfrom\s*(['"`])([^'"`]+)\1/g,
      /\bimport\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g,
   ];

   for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(masked)) !== null) {
         const id = Number(match[2].slice(STRING_TOKEN.length, -2));
         const value = strings[id];
         if (typeof value === 'string' && value !== '') specifiers.add(value);
      }
   }
   return [...specifiers];
}

/**
 * Turn a relative specifier into a file path, trying `.js` and `index.js`.
 * @param {string} fromFile
 * @param {string} specifier
 * @returns {string|null} absolute path, or null when the target is missing
 */
function resolveSpecifier(fromFile, specifier) {
   const base = path.resolve(path.dirname(fromFile), specifier);
   const candidates = [base, base + '.js', path.join(base, 'index.js')];
   for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
   }
   return null;
}

/* ---------- diagram ---------- */

/**
 * @typedef {Object} Graph
 * @property {string[]} nodes     Node ids, in draw order.
 * @property {Map<string,string>} labels  Node id -> display label.
 * @property {Map<string,string>} groups  Node id -> folder name.
 * @property {Map<string,string>} externals Node id -> module name.
 * @property {Array<[string,string,string]>} edges  [from id, to id, line label]
 */

/**
 * Build the import graph. `@minecraft/*` nodes are always collected so the
 * saved data is complete; the render step decides whether to draw them.
 * @param {string[]} files
 * @returns {Graph}
 */
function buildGraph(files) {
   /** @type {Graph} */
   const graph = { nodes: [], labels: new Map(), groups: new Map(), externals: new Map(), edges: [] };

   const idByFile = new Map();
   const edgeKeys = new Set();
   let nextId = 0;

   /** @param {string} file @returns {string} */
   function nodeId(file) {
      let id = idByFile.get(file);
      if (!id) {
         id = 'n' + nextId++;
         idByFile.set(file, id);
         graph.nodes.push(id);
         const relative = path.relative(SCRIPTS, file).split(path.sep).join('/');
         graph.labels.set(id, relative);
         const slash = relative.indexOf('/');
         graph.groups.set(id, slash === -1 ? ROOT_GROUP : relative.slice(0, slash));
      }
      return id;
   }

   /** @param {string} from @param {string} to */
   function addEdge(from, to) {
      const key = from + '\u0000' + to;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      graph.edges.push([from, to, '']);
   }

   const fileSet = new Set(files);

   for (const file of files) {
      const from = nodeId(file);
      let source;
      try {
         source = fs.readFileSync(file, 'utf8');
      } catch {
         continue;
      }

      for (const specifier of parseImports(source)) {
         if (specifier.startsWith('@minecraft/')) {
            let id = graph.externals.get(specifier);
            if (!id) {
               id = 'x' + graph.externals.size;
               graph.externals.set(specifier, id);
            }
            addEdge(from, id);
            continue;
         }

         if (!specifier.startsWith('.')) continue; // bare package or node: built-in
         const target = resolveSpecifier(file, specifier);
         if (!target || !fileSet.has(target)) continue;
         addEdge(from, nodeId(target));
      }
   }

   return graph;
}

/**
 * Quote a Mermaid label.
 * @param {string} text
 * @returns {string}
 */
function label(text) {
   return '["' + text.replace(/"/g, '#quot;') + '"]';
}

/**
 * Render the graph as Mermaid text.
 * @param {Graph} graph
 * @param {Options} options
 * @returns {string}
 */
function render(graph, options) {
   const lines = ['flowchart TD'];
   const drawn = new Set();
   const externalIds = new Set(graph.externals.values());
   const showExternals = options.external;

   /**
    * @param {string} id
    * @param {string} text
    * @param {string} [indent]
    */
   function drawNode(id, text, indent = '   ') {
      if (drawn.has(id)) return;
      drawn.add(id);
      lines.push(indent + id + (externalIds.has(id) ? '[("' + text + '")]' : label(text)));
   }

   if (!options.groups) {
      for (const id of graph.nodes) drawNode(id, graph.labels.get(id) ?? id);
      if (showExternals) for (const [specifier, id] of graph.externals) drawNode(id, specifier);
   } else {
      const rank = (name) =>
         name === ROOT_GROUP
            ? -1
            : GROUP_ORDER.indexOf(name) === -1
              ? GROUP_ORDER.length
              : GROUP_ORDER.indexOf(name);

      const order = [...new Set(graph.nodes.map((id) => graph.groups.get(id)))];
      order.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

      // Nodes in a group show only the file name; the group name gives the folder.
      for (const group of order) {
         const members = graph.nodes.filter((id) => graph.groups.get(id) === group);
         lines.push('   subgraph ' + 'g_' + group.replace(/[^A-Za-z0-9_]/g, '_') + '["' + group + '"]');
         for (const id of members) {
            const relative = graph.labels.get(id) ?? id;
            const name = group === ROOT_GROUP ? relative : relative.slice(group.length + 1);
            drawNode(id, name, '      ');
         }
         lines.push('   end');
      }

      if (showExternals && graph.externals.size > 0) {
         lines.push('   subgraph g_minecraft["@minecraft"]');
         for (const [specifier, id] of graph.externals) drawNode(id, specifier, '      ');
         lines.push('   end');
      }
   }

   for (const [from, to] of graph.edges) {
      if (!showExternals && externalIds.has(to)) continue;
      lines.push('   ' + from + ' --> ' + to);
   }

   return lines.join('\n') + '\n';
}

/* ---------- data ---------- */

/**
 * Wrap a diagram in a Markdown page. A ```mermaid fenced block is what the
 * VS Code Markdown preview reads (built-in Mermaid support, version 11.12.0).
 * @param {string} diagram Mermaid text from render().
 * @param {Object} data    Data from toData(), used for the summary line.
 * @returns {string}
 */
function renderMarkdown(diagram, data) {
   return [
      '# Script imports',
      '',
      'Mermaid diagram of `behavior_packs/uhcrun-b/scripts`.',
      'Open this file in the VS Code Markdown preview (Ctrl+Shift+V) to see it.',
      '',
      data.files + ' files, ' + data.edges.length + ' import edges, ' + data.groups.length + ' groups.',
      '',
      '```mermaid',
      diagram.trimEnd(),
      '```',
      '',
      'The same graph is in `graph.json`. Regenerate both with `node test/flowchart.js`.',
      '',
   ].join('\n');
}

/**
 * Turn the graph into plain data. `--no-groups` puts every file in one group
 * and `--external` controls the external list and its edges, so JSON output
 * follows the same options as the diagram.
 * @param {Graph} graph
 * @param {number} fileCount
 * @param {Options} options
 * @returns {Object}
 */
function toData(graph, fileCount, options) {
   const groups = new Map();
   if (options.groups) {
      for (const id of graph.nodes) {
         const group = graph.groups.get(id);
         if (!groups.has(group)) groups.set(group, []);
         groups.get(group).push(graph.labels.get(id));
      }
   } else {
      groups.set(FLAT_GROUP, graph.nodes.map((id) => graph.labels.get(id)));
   }

   const externalNameById = new Map([...graph.externals].map(([name, id]) => [id, name]));
   const externalIds = new Set(graph.externals.values());
   const nameOf = (id) => graph.labels.get(id) ?? externalNameById.get(id);

   return {
      root: 'behavior_packs/uhcrun-b/scripts',
      files: fileCount,
      groups: [...groups].map(([name, files]) => ({ name, files })),
      externals: options.external ? [...graph.externals.keys()] : [],
      edges: graph.edges
         .filter(([, to]) => options.external || !externalIds.has(to))
         .map(([from, to]) => ({ from: nameOf(from), to: nameOf(to) })),
   };
}

/**
 * Write the data and Markdown files, creating the folder on first use.
 * @param {Object} data
 * @param {string} markdown
 * @returns {string[]} absolute paths written
 */
function saveData(data, markdown) {
   fs.mkdirSync(DATA_DIR, { recursive: true });
   fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2) + '\n');
   fs.writeFileSync(MD_FILE, markdown);
   return [DATA_FILE, MD_FILE];
}

/* ---------- main ---------- */

/**
 * Entry point.
 * @returns {number} process exit code
 */
function main() {
   const { help, error, options } = parseArgs(process.argv.slice(2));

   if (error) {
      console.error(error);
      console.error('Run `node test/flowchart.js --help` to see the options.');
      return 2;
   }

   if (help) {
      console.log(HELP);
      return 0;
   }

   if (!fs.existsSync(SCRIPTS)) {
      console.error('Not found: ' + path.relative(ROOT, SCRIPTS));
      return 1;
   }

   const files = listScripts(SCRIPTS);
   const graph = buildGraph(files);

   if (options.save) {
      // The saved files always use the full graph (groups on, externals on),
      // so a run with --external, --no-groups or --json does not change them.
      const savedOptions = { ...options, groups: true, external: true };
      const savedData = toData(graph, files.length, savedOptions);
      const saved = saveData(
         savedData,
         renderMarkdown(render(graph, { ...savedOptions, external: false }), savedData),
      );
      console.error('Wrote ' + saved.map((file) => path.relative(ROOT, file)).join(' and '));
   }

   const data = toData(graph, files.length, options);
   const diagram = render(graph, options);
   const text = options.json
      ? JSON.stringify(data, null, 2) + '\n'
      : options.md
        ? renderMarkdown(diagram.trimEnd() + '\n', data)
        : diagram;
   process.stdout.write(text);
   console.error('(' + files.length + ' files, ' + graph.edges.length + ' edges)');

   if (options.out) {
      const target = path.resolve(ROOT, options.out);
      try {
         fs.writeFileSync(target, text);
      } catch (writeError) {
         const reason = writeError instanceof Error ? writeError.message : String(writeError);
         console.error('Cannot write ' + options.out + ': ' + reason);
         return 1;
      }
      console.error('Wrote ' + path.relative(ROOT, target));
   }

   return 0;
}

process.exitCode = main();
