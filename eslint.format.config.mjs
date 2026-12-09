import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import perfectionist from 'eslint-plugin-perfectionist';

import customFormatRules from './eslint-format-rules.mjs';

const configDir = path.dirname(fileURLToPath(import.meta.url));

async function loadTsParser() {
  for (const pkg of ['@typescript-eslint/parser', 'typescript-eslint']) {
    try {
      const mod = await import(pkg);
      const parser = mod.default?.parser ?? mod.parser ?? mod.default ?? mod;
      if (parser && typeof parser.parseForESLint === 'function') {
        return parser;
      }
    } catch {
      // Optional dependency in pure JS projects
    }
  }
  return null;
}

async function loadPrettierPlugin() {
  try {
    const mod = await import('eslint-plugin-prettier');
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

function readJsonIfExists(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function detectProjectFeatures() {
  const pkg =
    readJsonIfExists(path.join(configDir, 'package.json')) ??
    readJsonIfExists(path.join(process.cwd(), 'package.json'));

  const allDeps = {
    ...pkg?.dependencies,
    ...pkg?.devDependencies,
    ...pkg?.peerDependencies,
  };

  const prettierrc =
    readJsonIfExists(path.join(configDir, '.prettierrc')) ??
    readJsonIfExists(path.join(configDir, '.prettierrc.json')) ??
    readJsonIfExists(path.join(process.cwd(), '.prettierrc')) ??
    readJsonIfExists(path.join(process.cwd(), '.prettierrc.json'));

  return {
    hasReact: Boolean(allDeps.react || allDeps.preact || allDeps['react-native']),
    hasReactQuery: Boolean(allDeps['@tanstack/react-query'] || allDeps['react-query']),
    printWidth: typeof prettierrc?.printWidth === 'number' ? prettierrc.printWidth : 100,
  };
}

const tsParser = await loadTsParser();
const prettierPlugin = await loadPrettierPlugin();
const { hasReact, hasReactQuery, printWidth } = detectProjectFeatures();

const lineLengthAsc = {
  order: 'asc',
  type: 'line-length',
  fallbackSort: {
    order: 'asc',
    type: 'alphabetical',
  },
};

const plugins = {
  perfectionist,
  'custom-format': customFormatRules,
  ...(prettierPlugin ? { prettier: prettierPlugin } : {}),
};

const rules = {
  // 1. Imports: push to top, external vs internal separated by 1 blank line, sort by line-length asc -> alpha asc
  'custom-format/imports-first': 'error',
  'perfectionist/sort-imports': [
    'error',
    {
      ...lineLengthAsc,
      newlinesInside: 0,
      newlinesBetween: 1,
      sortSideEffects: false,
      maxLineLength: printWidth,
      internalPattern: ['^@/.*', '^~/.*', '^#/.*', '^src/.*'],
      groups: [
        ['value-builtin', 'value-external', 'type-builtin', 'type-external'],
        [
          'value-internal',
          'value-parent',
          'value-sibling',
          'value-index',
          'type-internal',
          'type-parent',
          'type-sibling',
          'type-index',
        ],
        'unknown',
      ],
    },
  ],
  'perfectionist/sort-named-imports': ['error', lineLengthAsc],

  // 2. React / React Native / Next.js / Preact rules (auto-enabled when React is present)
  ...(hasReact
    ? {
        'custom-format/react-hooks-order': 'error',
        'perfectionist/sort-jsx-props': ['error', lineLengthAsc],
      }
    : {}),

  // 3. Objects: sort fields (including values) by line-length asc -> alpha asc
  // When React Query is used, keep queryFn/mutationFn before callbacks whose TS types are inferred from them
  'perfectionist/sort-objects': [
    'error',
    {
      ...lineLengthAsc,
      partitionByNewLine: false,
      partitionByComment: false,
      ...(hasReactQuery
        ? {
            groups: ['unknown', 'query-fn', 'query-dependent'],
            customGroups: [
              {
                groupName: 'query-fn',
                elementNamePattern: '^(queryFn|mutationFn)$',
              },
              {
                groupName: 'query-dependent',
                elementNamePattern:
                  '^(getNextPageParam|getPreviousPageParam|select|onSuccess|onSettled)$',
              },
            ],
          }
        : {}),
    },
  ],

  // 4. Enums, interfaces, object types, union/intersection types
  'perfectionist/sort-enums': ['error', lineLengthAsc],
  'perfectionist/sort-interfaces': ['error', lineLengthAsc],
  'perfectionist/sort-object-types': ['error', lineLengthAsc],
  'perfectionist/sort-union-types': ['error', lineLengthAsc],
  'perfectionist/sort-intersection-types': ['error', lineLengthAsc],

  // 5. Keep Prettier formatting 100% consistent so save-on-format never conflicts
  ...(prettierPlugin ? { 'prettier/prettier': 'error' } : {}),
};

const config = [
  {
    ignores: [
      'out/**',
      'dist/**',
      'build/**',
      '.expo/**',
      '.next/**',
      '.nuxt/**',
      '.astro/**',
      '.cache/**',
      '.turbo/**',
      '.output/**',
      '.prisma/**',
      'coverage/**',
      'next-env.d.ts',
      '.svelte-kit/**',
      'node_modules/**',
      '**/generated/**',
      'components.d.ts',
      'auto-imports.d.ts',
      'prisma/migrations/**',
      'eslint-format-rules.*',
      'eslint.format.config.*',
    ],
  },
  {
    files: tsParser ? ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'] : ['**/*.{js,mjs,cjs,jsx}'],
    linterOptions: {
      noInlineConfig: true,
    },
    languageOptions: {
      ...(tsParser ? { parser: tsParser } : {}),
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins,
    rules,
  },
];

export default config;
