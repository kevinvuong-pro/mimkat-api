function getStatementStartWithComments(stmt, sourceCode, prevStmt) {
  const comments = sourceCode.getCommentsBefore(stmt).filter((comment) => {
    if (prevStmt && comment.loc.start.line === prevStmt.loc.end.line) {
      return false;
    }
    return true;
  });
  if (comments.length > 0) {
    return comments[0];
  }
  return stmt;
}

function getStatementEndWithTrailingComment(stmt, sourceCode) {
  const commentsAfter = sourceCode.getCommentsAfter(stmt);
  let end = stmt.range[1];
  for (const comment of commentsAfter) {
    if (comment.loc.start.line === stmt.loc.end.line) {
      end = comment.range[1];
    } else {
      break;
    }
  }
  return end;
}

function getStatementRangeWithLeadingComments(stmt, sourceCode, prevStmt) {
  const startNode = getStatementStartWithComments(stmt, sourceCode, prevStmt);
  const lineStart = sourceCode.getIndexFromLoc({
    line: startNode.loc.start.line,
    column: 0,
  });
  const end = getStatementEndWithTrailingComment(stmt, sourceCode);
  return [lineStart, end];
}

function removeStatementFix(fixer, stmt, sourceCode, prevStmt) {
  const [start, end] = getStatementRangeWithLeadingComments(stmt, sourceCode, prevStmt);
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
            const prevOfImport = i > 0 ? body[i - 1] : null;
            const prevOfAnchor = firstNonImportIndex > 0 ? body[firstNonImportIndex - 1] : null;
            context.report({
              node: stmt,
              message: 'Import declarations must be placed at the top of the file.',
              fix(fixer) {
                const [srcStart, srcEnd] = getStatementRangeWithLeadingComments(
                  stmt,
                  sourceCode,
                  prevOfImport,
                );
                const importText = sourceCode.text.slice(srcStart, srcEnd);
                const anchorStmt = body[firstNonImportIndex];
                const anchorStartNode = getStatementStartWithComments(
                  anchorStmt,
                  sourceCode,
                  prevOfAnchor,
                );
                const insertPos = sourceCode.getIndexFromLoc({
                  line: anchorStartNode.loc.start.line,
                  column: 0,
                });
                return [
                  fixer.insertTextBeforeRange([insertPos, insertPos], `${importText}\n`),
                  removeStatementFix(fixer, stmt, sourceCode, prevOfImport),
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
