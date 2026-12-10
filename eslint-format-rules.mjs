const HOOK_NAME_REGEX = /^use[A-Z0-9]/;

const ORDER_SENSITIVE_HOOKS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);

function getHookSortKey(stmt, sourceCode) {
  const baseIndentLen = getIndentation(stmt, sourceCode).length;
  const rawText = sourceCode.getText(stmt);
  const lines = rawText.split(/\r?\n/);
  let maxLineLength = 0;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trimEnd();
    if (i === lines.length - 1 && line.endsWith(';')) {
      line = line.slice(0, -1);
    }
    const visualLen = i === 0 ? line.length : Math.max(0, line.length - baseIndentLen);
    if (visualLen > maxLineLength) {
      maxLineLength = visualLen;
    }
  }

  const normalized = rawText.replace(/;\s*$/, '');
  return {
    maxLineLength,
    lower: normalized.toLowerCase(),
    raw: normalized,
  };
}

function compareHookSortKeys(a, b) {
  if (a.maxLineLength !== b.maxLineLength) {
    return a.maxLineLength - b.maxLineLength;
  }
  if (a.lower !== b.lower) {
    return a.lower < b.lower ? -1 : 1;
  }
  if (a.raw !== b.raw) {
    return a.raw < b.raw ? -1 : 1;
  }
  return 0;
}

function sortHookGroupSafely(group, sourceCode) {
  const n = group.length;
  const keys = group.map((item) => getHookSortKey(item.stmt, sourceCode));
  const inDegree = new Array(n).fill(0);
  const dependents = Array.from({ length: n }, () => []);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (dependsOnStatements(group[j].stmt, [group[i].stmt])) {
        dependents[i].push(j);
        inDegree[j] += 1;
      }
    }
  }

  const available = [];
  for (let i = 0; i < n; i++) {
    if (inDegree[i] === 0) available.push(i);
  }

  const sortedIndices = [];
  while (available.length > 0) {
    available.sort((a, b) => compareHookSortKeys(keys[a], keys[b]) || a - b);
    const next = available.shift();
    sortedIndices.push(next);
    for (const dep of dependents[next]) {
      inDegree[dep] -= 1;
      if (inDegree[dep] === 0) {
        available.push(dep);
      }
    }
  }

  return sortedIndices;
}

const NON_HOISTABLE_TYPES = new Set([
  'ExpressionStatement',
  'IfStatement',
  'ReturnStatement',
  'ThrowStatement',
  'SwitchStatement',
  'TryStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]);

function unwrapExpression(node) {
  let current = node;
  while (
    current &&
    (current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'ChainExpression')
  ) {
    current = current.expression;
  }
  return current;
}

function getHookNameFromCall(callExpr) {
  if (!callExpr || callExpr.type !== 'CallExpression') return null;
  const callee = callExpr.callee;
  if (callee.type === 'Identifier' && HOOK_NAME_REGEX.test(callee.name)) {
    return callee.name;
  }
  if (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'React' &&
    callee.property.type === 'Identifier' &&
    HOOK_NAME_REGEX.test(callee.property.name)
  ) {
    return callee.property.name;
  }
  return null;
}

function getStatementHookName(stmt) {
  if (stmt.type === 'ExpressionStatement') {
    return getHookNameFromCall(unwrapExpression(stmt.expression));
  }
  if (stmt.type === 'VariableDeclaration' && stmt.declarations.length === 1) {
    const init = stmt.declarations[0].init;
    if (!init) return null;
    return getHookNameFromCall(unwrapExpression(init));
  }
  return null;
}

function collectPatternIdentifiers(pattern, out) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      out.add(pattern.name);
      break;
    case 'ObjectPattern':
      for (const prop of pattern.properties) {
        if (prop.type === 'RestElement') {
          collectPatternIdentifiers(prop.argument, out);
        } else {
          collectPatternIdentifiers(prop.value, out);
        }
      }
      break;
    case 'ArrayPattern':
      for (const elem of pattern.elements) {
        collectPatternIdentifiers(elem, out);
      }
      break;
    case 'AssignmentPattern':
      collectPatternIdentifiers(pattern.left, out);
      break;
    case 'RestElement':
      collectPatternIdentifiers(pattern.argument, out);
      break;
    default:
      break;
  }
}

function getDeclaredIdentifiers(stmt) {
  const names = new Set();
  if (stmt.type === 'VariableDeclaration') {
    for (const decl of stmt.declarations) {
      collectPatternIdentifiers(decl.id, names);
    }
  } else if (stmt.type === 'FunctionDeclaration' && stmt.id) {
    names.add(stmt.id.name);
  } else if (stmt.type === 'ClassDeclaration' && stmt.id) {
    names.add(stmt.id.name);
  }
  return names;
}

function collectReferencedIdentifiers(node, out) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'Identifier') {
    out.add(node.name);
    return;
  }
  for (const key of Object.keys(node)) {
    if (
      key === 'parent' ||
      key === 'loc' ||
      key === 'range' ||
      key === 'tokens' ||
      key === 'comments'
    ) {
      continue;
    }
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item === 'object' && typeof item.type === 'string') {
          collectReferencedIdentifiers(item, out);
        }
      }
    } else if (child && typeof child === 'object' && typeof child.type === 'string') {
      if (node.type === 'MemberExpression' && key === 'property' && !node.computed) {
        continue;
      }
      if (node.type === 'Property' && key === 'key' && !node.computed && !node.shorthand) {
        continue;
      }
      collectReferencedIdentifiers(child, out);
    }
  }
}

function dependsOnStatements(targetStmt, priorStmts) {
  const declared = new Set();
  for (const s of priorStmts) {
    for (const name of getDeclaredIdentifiers(s)) {
      declared.add(name);
    }
  }
  if (declared.size === 0) return false;

  const referenced = new Set();
  if (targetStmt.type === 'VariableDeclaration') {
    for (const decl of targetStmt.declarations) {
      collectReferencedIdentifiers(decl.init, referenced);
      collectReferencedIdentifiers(decl.id, referenced);
    }
  } else {
    collectReferencedIdentifiers(targetStmt, referenced);
  }

  for (const name of referenced) {
    if (declared.has(name)) return true;
  }
  return false;
}

function hasNonHoistableStatement(stmts) {
  return stmts.some((s) => NON_HOISTABLE_TYPES.has(s.type));
}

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

function getIndentation(node, sourceCode) {
  const line = sourceCode.lines[node.loc.start.line - 1] || '';
  const match = line.match(/^(\s*)/);
  return match ? match[1] : '';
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

const reactHooksOrderRule = {
  meta: {
    type: 'layout',
    docs: {
      description:
        'Enforce React hooks at the top of components/custom hooks, grouped by hook type with a blank line between different hook groups.',
    },
    fixable: 'code',
    schema: [],
  },
  create(context) {
    const sourceCode = context.sourceCode;

    function checkFunctionBody(node) {
      if (!node.body || node.body.type !== 'BlockStatement') return;
      const stmts = node.body.body;
      if (stmts.length === 0) return;

      const hookInfos = stmts.map((stmt, index) => ({
        stmt,
        index,
        hookName: getStatementHookName(stmt),
      }));

      const hasAnyHook = hookInfos.some((info) => info.hookName !== null);
      if (!hasAnyHook) return;

      // 1. Hoist all safe hooks appearing after a non-hook statement in a single pass
      let firstNonHookIndex = -1;
      const hoistableHooks = [];
      const nonHoistedAfterAnchor = [];

      for (const info of hookInfos) {
        if (info.hookName === null) {
          if (firstNonHookIndex === -1) firstNonHookIndex = info.index;
          nonHoistedAfterAnchor.push(info.stmt);
          continue;
        }
        if (firstNonHookIndex !== -1) {
          if (
            hasNonHoistableStatement(nonHoistedAfterAnchor) ||
            dependsOnStatements(info.stmt, nonHoistedAfterAnchor)
          ) {
            nonHoistedAfterAnchor.push(info.stmt);
            continue;
          }
          hoistableHooks.push(info);
        }
      }

      if (hoistableHooks.length > 0) {
        const firstHoistable = hoistableHooks[0];
        const prevOfAnchor = firstNonHookIndex > 0 ? stmts[firstNonHookIndex - 1] : null;
        context.report({
          node: firstHoistable.stmt,
          message: `React hook '${firstHoistable.hookName}' should be placed at the top of the function before non-hook statements.`,
          fix(fixer) {
            const anchorStmt = stmts[firstNonHookIndex];
            const anchorStartNode = getStatementStartWithComments(
              anchorStmt,
              sourceCode,
              prevOfAnchor,
            );
            const insertPos = sourceCode.getIndexFromLoc({
              line: anchorStartNode.loc.start.line,
              column: 0,
            });

            const texts = [];
            const fixes = [];
            for (const info of hoistableHooks) {
              const prevOfInfo = info.index > 0 ? stmts[info.index - 1] : null;
              const [srcStart, srcEnd] = getStatementRangeWithLeadingComments(
                info.stmt,
                sourceCode,
                prevOfInfo,
              );
              texts.push(sourceCode.text.slice(srcStart, srcEnd));
              fixes.push(removeStatementFix(fixer, info.stmt, sourceCode, prevOfInfo));
            }

            fixes.unshift(
              fixer.insertTextBeforeRange([insertPos, insertPos], `${texts.join('\n\n')}\n\n`),
            );
            return fixes;
          },
        });
        return;
      }

      const topHooks = firstNonHookIndex === -1 ? hookInfos : hookInfos.slice(0, firstNonHookIndex);

      // 2. Group hooks of the same type if split across non-adjacent groups
      const lastSeenIndexByHook = new Map();
      for (let i = 0; i < topHooks.length; i++) {
        const current = topHooks[i];
        const prevIndex = lastSeenIndexByHook.get(current.hookName);
        if (prevIndex !== undefined && prevIndex < i - 1) {
          const betweenStmts = topHooks.slice(prevIndex + 1, i).map((h) => h.stmt);
          if (!dependsOnStatements(current.stmt, betweenStmts)) {
            const prevOfCurrent = topHooks[i - 1].stmt;
            context.report({
              node: current.stmt,
              message: `React hook '${current.hookName}' should be grouped together with other '${current.hookName}' hooks.`,
              fix(fixer) {
                const [srcStart, srcEnd] = getStatementRangeWithLeadingComments(
                  current.stmt,
                  sourceCode,
                  prevOfCurrent,
                );
                const stmtText = sourceCode.text.slice(srcStart, srcEnd);
                const targetHookStmt = topHooks[prevIndex].stmt;
                const targetEnd = getStatementEndWithTrailingComment(targetHookStmt, sourceCode);
                return [
                  fixer.insertTextAfterRange([targetEnd, targetEnd], `\n${stmtText}`),
                  removeStatementFix(fixer, current.stmt, sourceCode, prevOfCurrent),
                ];
              },
            });
            return;
          }
        }
        lastSeenIndexByHook.set(current.hookName, i);
      }

      // 2.5. Sort hooks within each consecutive same-type group by longest-line length asc -> alpha asc
      // Skip order-sensitive effect hooks and preserve any variable dependencies within a group
      let groupStart = 0;
      while (groupStart < topHooks.length) {
        let groupEnd = groupStart + 1;
        while (
          groupEnd < topHooks.length &&
          topHooks[groupEnd].hookName === topHooks[groupStart].hookName
        ) {
          groupEnd += 1;
        }

        const group = topHooks.slice(groupStart, groupEnd);
        const hookName = group[0].hookName;
        if (group.length > 1 && !ORDER_SENSITIVE_HOOKS.has(hookName)) {
          const sortedIndices = sortHookGroupSafely(group, sourceCode);
          const firstOutOfOrder = sortedIndices.findIndex((origIdx, pos) => origIdx !== pos);
          if (firstOutOfOrder !== -1) {
            const firstItem = group[0];
            const lastItem = group[group.length - 1];
            const prevOfFirst = firstItem.index > 0 ? stmts[firstItem.index - 1] : null;
            const [rangeStart] = getStatementRangeWithLeadingComments(
              firstItem.stmt,
              sourceCode,
              prevOfFirst,
            );
            const rangeEnd = getStatementEndWithTrailingComment(lastItem.stmt, sourceCode);

            context.report({
              node: group[firstOutOfOrder].stmt,
              message: `Sort '${hookName}' hooks by line length ascending.`,
              fix(fixer) {
                const reorderedTexts = sortedIndices.map((origIdx) => {
                  const item = group[origIdx];
                  const prevOfItem = item.index > 0 ? stmts[item.index - 1] : null;
                  const [s, e] = getStatementRangeWithLeadingComments(
                    item.stmt,
                    sourceCode,
                    prevOfItem,
                  );
                  return sourceCode.text.slice(s, e);
                });
                return fixer.replaceTextRange([rangeStart, rangeEnd], reorderedTexts.join('\n'));
              },
            });
            return;
          }
        }

        groupStart = groupEnd;
      }

      // 3. Enforce spacing between consecutive hooks (0 blank lines if same type, 1 blank line if different)
      for (let i = 1; i < topHooks.length; i++) {
        const prev = topHooks[i - 1];
        const curr = topHooks[i];
        const prevEnd = getStatementEndWithTrailingComment(prev.stmt, sourceCode);
        const currStartNode = getStatementStartWithComments(curr.stmt, sourceCode, prev.stmt);
        const lineDiff = currStartNode.loc.start.line - prev.stmt.loc.end.line;
        const hasLeadingComment = currStartNode !== curr.stmt;

        if (prev.hookName === curr.hookName) {
          if (lineDiff > 1 && !hasLeadingComment) {
            const indent = getIndentation(curr.stmt, sourceCode);
            context.report({
              node: curr.stmt,
              message: `Remove blank line between consecutive '${curr.hookName}' hooks.`,
              fix(fixer) {
                return fixer.replaceTextRange([prevEnd, curr.stmt.range[0]], `\n${indent}`);
              },
            });
          }
        } else if (lineDiff !== 2) {
          const indent = getIndentation(currStartNode, sourceCode);
          context.report({
            node: curr.stmt,
            message: `Expected 1 blank line between '${prev.hookName}' and '${curr.hookName}'.`,
            fix(fixer) {
              return fixer.replaceTextRange([prevEnd, currStartNode.range[0]], `\n\n${indent}`);
            },
          });
        }
      }

      // 4. Enforce 1 blank line between the last hook and the first non-hook statement
      if (firstNonHookIndex !== -1 && topHooks.length > 0) {
        const lastHook = topHooks[topHooks.length - 1];
        const firstNonHook = stmts[firstNonHookIndex];
        const lastHookEnd = getStatementEndWithTrailingComment(lastHook.stmt, sourceCode);
        const nextStartNode = getStatementStartWithComments(
          firstNonHook,
          sourceCode,
          lastHook.stmt,
        );
        const lineDiff = nextStartNode.loc.start.line - lastHook.stmt.loc.end.line;
        if (lineDiff < 2) {
          const indent = getIndentation(nextStartNode, sourceCode);
          context.report({
            node: firstNonHook,
            message: 'Expected 1 blank line after React hooks.',
            fix(fixer) {
              return fixer.replaceTextRange([lastHookEnd, nextStartNode.range[0]], `\n\n${indent}`);
            },
          });
        }
      }
    }

    return {
      FunctionDeclaration: checkFunctionBody,
      FunctionExpression: checkFunctionBody,
      ArrowFunctionExpression: checkFunctionBody,
    };
  },
};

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

const rules = {
  rules: {
    'imports-first': importsFirstRule,
    'react-hooks-order': reactHooksOrderRule,
  },
};

export default rules;
