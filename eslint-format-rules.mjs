function getStatementStartWithComments(stmt, sourceCode) {
  const comments = sourceCode.getCommentsBefore(stmt);
  if (comments.length > 0) {
    return comments[0];
  }
  return stmt;
}

function getStatementRangeWithLeadingComments(stmt, sourceCode) {
  const startNode = getStatementStartWithComments(stmt, sourceCode);
  const lineStart = sourceCode.getIndexFromLoc({
    line: startNode.loc.start.line,
    column: 0,
  });
  return [lineStart, stmt.range[1]];
}

function removeStatementFix(fixer, stmt, sourceCode) {
  const [start, end] = getStatementRangeWithLeadingComments(stmt, sourceCode);
  const textAfter = sourceCode.text.slice(end);
  const trailingNewlines = textAfter.match(/^\r?\n+/);
  const removeEnd = trailingNewlines ? end + trailingNewlines[0].length : end;
  return fixer.removeRange([start, removeEnd]);
}

const importsFirstRule = {
  meta: {
    type: 'layout',
    docs: {
      description: 'Ensure all import declarations appear at the top of the file.',
    },
    fixable: 'code',
    schema: [],
  },
  create(context) {
    const sourceCode = context.sourceCode;

    return {
      Program(program) {
        const body = program.body;
        let firstNonImportIndex = -1;

        for (let i = 0; i < body.length; i++) {
          const stmt = body[i];
          const isDirective =
            stmt.type === 'ExpressionStatement' && typeof stmt.directive === 'string';
          if (isDirective) continue;

          if (stmt.type !== 'ImportDeclaration') {
            if (firstNonImportIndex === -1) firstNonImportIndex = i;
            continue;
          }

          if (firstNonImportIndex !== -1) {
            context.report({
              node: stmt,
              message: 'Import declarations must be placed at the top of the file.',
              fix(fixer) {
                const [srcStart, srcEnd] = getStatementRangeWithLeadingComments(stmt, sourceCode);
                const importText = sourceCode.text.slice(srcStart, srcEnd);
                const anchorStmt = body[firstNonImportIndex];
                const anchorStartNode = getStatementStartWithComments(anchorStmt, sourceCode);
                const insertPos = sourceCode.getIndexFromLoc({
                  line: anchorStartNode.loc.start.line,
                  column: 0,
                });
                return [
                  fixer.insertTextBeforeRange([insertPos, insertPos], `${importText}\n`),
                  removeStatementFix(fixer, stmt, sourceCode),
                ];
              },
            });
            return;
          }
        }
      },
    };
  },
};

export default {
  rules: {
    'imports-first': importsFirstRule,
  },
};
