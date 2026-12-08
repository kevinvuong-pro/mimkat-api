import tseslint from 'typescript-eslint';
import perfectionist from 'eslint-plugin-perfectionist';
import eslintPluginPrettier from 'eslint-plugin-prettier';

import customFormatRules from './eslint-format-rules.mjs';

const lineLengthAsc = {
  order: 'asc',
  type: 'line-length',
  fallbackSort: {
    order: 'asc',
    type: 'alphabetical',
  },
};

export default [
  {
    ignores: [
      'dist/**',
      '.prisma/**',
      'coverage/**',
      'node_modules/**',
      'src/generated/**',
      'prisma/migrations/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts}'],
    linterOptions: {
      noInlineConfig: true,
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      perfectionist,
      prettier: eslintPluginPrettier,
      'custom-format': customFormatRules,
    },
    rules: {
      // 1. Imports: push to top, group external vs internal with 1 blank line, sort by line-length asc -> alpha asc
      'custom-format/imports-first': 'error',
      'perfectionist/sort-imports': [
        'error',
        {
          ...lineLengthAsc,
          maxLineLength: 100,
          newlinesInside: 0,
          newlinesBetween: 1,
          sortSideEffects: false,
          internalPattern: ['^@/.*'],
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

      // 2. Objects: sort fields (including values) by line-length asc -> alpha asc
      'perfectionist/sort-objects': [
        'error',
        {
          ...lineLengthAsc,
          partitionByNewLine: false,
          partitionByComment: false,
        },
      ],

      // 3. Enums, interfaces, object types, union/intersection types
      'perfectionist/sort-enums': ['error', lineLengthAsc],
      'perfectionist/sort-interfaces': ['error', lineLengthAsc],
      'perfectionist/sort-object-types': ['error', lineLengthAsc],
      'perfectionist/sort-union-types': ['error', lineLengthAsc],
      'perfectionist/sort-intersection-types': ['error', lineLengthAsc],

      // Keep Prettier formatting 100% consistent so save-on-format never conflicts
      'prettier/prettier': 'error',
    },
  },
];
