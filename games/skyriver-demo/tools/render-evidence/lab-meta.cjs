'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const relational = new Set(['toBe', 'toEqual', 'toStrictEqual', 'toMatchObject', 'toBeCloseTo', 'toHaveLength', 'toBeLessThan', 'toBeLessThanOrEqual', 'toBeGreaterThan', 'toBeGreaterThanOrEqual', 'toContain', 'toContainEqual', 'toMatch', 'toThrow', 'toBeNull', 'toBeUndefined', 'toBeFalsy', 'toBeTruthy']);
const dependencies = new Map();
function modulePath(filename, module) {
  const resolved = path.resolve(path.dirname(filename), module);
  for (const candidate of [resolved, resolved + '.ts', path.join(resolved, 'index.ts')]) if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  return resolved + (path.extname(resolved) ? '' : '.ts');
}
function productClosure(modules) {
  const found = new Set();
  function visit(filename) {
    if (found.has(filename)) return;
    found.add(filename);
    if (!dependencies.has(filename)) {
      const children = [];
      if (fs.existsSync(filename)) {
        const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
        for (const statement of source.statements.filter(ts.isImportDeclaration)) {
          if (statement.importClause?.isTypeOnly || !statement.moduleSpecifier.text.startsWith('.')) continue;
          const bindings = statement.importClause?.namedBindings;
          if (bindings && ts.isNamedImports(bindings) && bindings.elements.every(item => item.isTypeOnly)) continue;
          children.push(modulePath(filename, statement.moduleSpecifier.text));
        }
      }
      dependencies.set(filename, children);
    }
    for (const child of dependencies.get(filename)) visit(child);
  }
  for (const module of modules) visit(module);
  return found;
}

function scanSource(text, filename = 'sample.test.ts') {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const scopes = [];
  const bindings = [];
  const helpers = new Map();
  const assertions = [];
  const runtimeImports = new Set();
  const sceneImports = new Set();
  const stateConstructors = new Set();
  const productBindings = new Map();
  const productModules = new Set();
  let productImports = false;
  const browserImports = new Set();
  for (const statement of source.statements.filter(ts.isImportDeclaration)) {
    const module = statement.moduleSpecifier.text;
    if (module.startsWith('../src/') || module.startsWith('@series-inc/')) productImports = true;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const product = module.includes('/src/') ? modulePath(filename, module) : module.startsWith('@series-inc/') ? `package:${module}` : null;
    if (product) productModules.add(product);
    const imported = clause.namedBindings;
    if (imported && ts.isNamedImports(imported)) for (const specifier of imported.elements) {
      const original = (specifier.propertyName ?? specifier.name).text;
      if (product && !specifier.isTypeOnly) productBindings.set(specifier.name.text, product);
      if ((module.startsWith('../src/') || module === '@series-inc/rundot-syncplay') && /^(?:createSkyriverTraffic|createSkyriverRuntime|createSkyriverRunnerSession|createSyncplaySession|createSkyriverScene|createSkyriverCity|advanceState)$/.test(original)) runtimeImports.add(specifier.name.text);
      if (module === 'three' && original === 'Scene') sceneImports.add(specifier.name.text);
      if (module.startsWith('../src/render/') && /^(?:SkyriverAtmosphere|SkyriverCity|SkyriverScene|SkyriverVolumeFogPass|SkyriverThreeMipBloomPass|SkyriverOpaquePass|SkyriverTransparentPass|SkyriverLightSelection)$/.test(original)) stateConstructors.add(specifier.name.text);
    }
    if (module === 'three' && imported && ts.isNamespaceImport(imported)) sceneImports.add(`${imported.name.text}.Scene`);
  }
  const root = { name: 'module', node: source, assertions: [], calls: new Set(), modules: new Set(), parent: null, runtime: false, test: null };
  scopes.push(root);

  function literal(node, seen = new Set()) {
    if (!node) return undefined;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node)) return literal(node.expression, seen);
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
      const value = literal(node.operand, seen);
      return typeof value === 'number' ? -value : undefined;
    }
    if (ts.isBinaryExpression(node)) {
      const left = literal(node.left, seen), right = literal(node.right, seen);
      if (typeof left === 'number' && typeof right === 'number') {
        switch (node.operatorToken.kind) {
          case ts.SyntaxKind.PlusToken: return left + right;
          case ts.SyntaxKind.MinusToken: return left - right;
          case ts.SyntaxKind.AsteriskToken: return left * right;
          case ts.SyntaxKind.SlashToken: return right !== 0 ? left / right : undefined;
          case ts.SyntaxKind.AsteriskAsteriskToken: return left ** right;
        }
      }
    }
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(value => literal(value, seen));
    if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).map(property => [property.name.getText(source), literal(property.initializer, seen)]));
    if (ts.isIdentifier(node) && !seen.has(node.text)) {
      for (let owner = node.parent; owner; owner = owner.parent) {
        const binding = bindings.find(row => row.owner === owner && row.name === node.text);
        if (binding) return literal(binding.value, new Set([...seen, node.text]));
      }
    }
    return undefined;
  }

  function nonzero(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
    if (typeof value === 'string') return value.length > 0;
    if (Array.isArray(value)) return value.length > 0 && value.some(nonzero);
    if (value && typeof value === 'object') return Object.values(value).some(nonzero);
    return false;
  }
  function arithmeticSubject(node, seen = new Set()) {
    if (!node) return false;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return arithmeticSubject(node.expression, seen);
    if (ts.isBinaryExpression(node)) return true;
    if (ts.isIdentifier(node) && !seen.has(node.text)) for (let owner = node.parent; owner; owner = owner.parent) {
      const binding = bindings.find(row => row.owner === owner && row.name === node.text);
      if (binding) return arithmeticSubject(binding.value, new Set([...seen, node.text]));
    }
    return false;
  }

  function expectCall(node) {
    let expression = node;
    let negated = false;
    while (ts.isPropertyAccessExpression(expression)) {
      if (expression.name.text === 'not') negated = true;
      expression = expression.expression;
    }
    return ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === 'expect' ? { call: expression, negated } : null;
  }

  function collectBindings(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const)) {
      let owner = node.parent;
      while (owner.parent && !ts.isBlock(owner) && !ts.isSourceFile(owner)) owner = owner.parent;
      bindings.push({ name: node.name.text, value: node.initializer, owner });
    }
    ts.forEachChild(node, collectBindings);
  }
  collectBindings(source);
  function collectBrowserImports(node) {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) {
      let value = node.initializer;
      while (ts.isAsExpression(value) || ts.isParenthesizedExpression(value)) value = value.expression;
      if (ts.isCallExpression(value) && value.arguments.length === 1 && ts.isStringLiteral(value.arguments[0]) && /require/i.test(value.expression.getText(source))) {
        const target = path.resolve(path.dirname(filename), value.arguments[0].text);
        if (fs.existsSync(target) && target.endsWith('.cjs')) {
          const program = ts.createSourceFile(target, fs.readFileSync(target, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
          let launch = false, goto = false, app = false;
          function inspect(item) {
            if (ts.isCallExpression(item) && ts.isPropertyAccessExpression(item.expression)) {
              if (item.expression.name.text === 'launch') launch = true;
              if (item.expression.name.text === 'goto') goto = true;
            }
            if (ts.isPropertyAccessExpression(item) && item.expression.getText(program) === 'window' && item.name.text === '__skyriver') app = true;
            ts.forEachChild(item, inspect);
          }
          inspect(program);
          if (launch && goto && app) for (const binding of node.name.elements) if (ts.isIdentifier(binding.name)) browserImports.add(binding.name.text);
        }
      }
    }
    ts.forEachChild(node, collectBrowserImports);
  }
  collectBrowserImports(source);

  function visit(node, scope) {
    if (ts.isFunctionLike(node) && node.body) {
      const parent = node.parent;
      const name = node.name?.getText(source) ?? (ts.isVariableDeclaration(parent) ? parent.name.getText(source) : `callback@${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
      const test = ts.isCallExpression(parent) && parent.arguments.includes(node) && /^(?:it|test)(?:$|\.|\()/.test(parent.expression.getText(source)) ? literal(parent.arguments[0]) : null;
      let statement = node;
      while (statement.parent && !ts.isBlock(statement.parent) && !ts.isSourceFile(statement.parent) && !ts.isFunctionLike(statement.parent)) statement = statement.parent;
      const leading = text.slice(statement.getFullStart(), statement.getStart(source));
      const references = [...leading.matchAll(/@lab-companion\s+(\S+)#([^\n]+)(?:\n|$)/g)].map(match => ({ file: match[1], test: match[2].trim() }));
      const hook = ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && ['beforeEach', 'beforeAll'].includes(parent.expression.text);
      const expectedFailure = ts.isCallExpression(parent) && /(?:^|\.)fails(?:$|\(|\.)/.test(parent.expression.getText(source));
      const blocker = /(?:LAB-BLOCKED:|@lab-blocker)\s*[^\n]*\b(thr_[a-zA-Z0-9]+)\b/.exec(leading)?.[1] ?? null;
      const child = { name, node, annotationLine: source.getLineAndCharacterOfPosition(statement.getStart(source)).line + 1, assertions: [], calls: new Set(), modules: new Set(), parent: scope, runtime: false, test: typeof test === 'string' ? test : null, hook, references, expectedFailure, blocker };
      scopes.push(child);
      if (node.name && ts.isIdentifier(node.name)) helpers.set(node.name.text, child);
      if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) helpers.set(parent.name.text, child);
      ts.forEachChild(node.body, item => visit(item, child));
      return;
    }
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text.startsWith('@series-inc/')) {
        const module = `package:${node.arguments[0].text}`;
        productImports = true;
        productModules.add(module);
        scope.modules.add(module);
      }
      if (ts.isIdentifier(node.expression)) scope.calls.add(node.expression.text);
      if (ts.isIdentifier(node.expression) && productBindings.has(node.expression.text)) scope.modules.add(productBindings.get(node.expression.text));
      if (ts.isIdentifier(node.expression) && (runtimeImports.has(node.expression.text) || browserImports.has(node.expression.text))) scope.runtime = true;
      if (ts.isPropertyAccessExpression(node.expression) && relational.has(node.expression.name.text)) {
        const expectation = expectCall(node.expression.expression);
        if (expectation) {
          const matcher = node.expression.name.text;
          const expected = literal(node.arguments[0]);
          const subject = expectation.call.arguments[0]?.getText(source) ?? '';
          const message = literal(expectation.call.arguments[1]);
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          let regime = false;
          if (!expectation.negated && (matcher === 'toBeGreaterThan' || matcher === 'toBeGreaterThanOrEqual')) regime = typeof expected === 'number' && (matcher === 'toBeGreaterThan' ? expected >= 0 : expected > 0);
          const subjectNode = expectation.call.arguments[0];
          const arithmetic = arithmeticSubject(subjectNode);
          if (!expectation.negated && !arithmetic && !ts.isTypeOfExpression(subjectNode) && ['toBe', 'toEqual', 'toStrictEqual', 'toMatchObject', 'toBeCloseTo', 'toHaveLength'].includes(matcher)) regime = nonzero(expected);
          if (expectation.negated && ['toBe', 'toEqual', 'toStrictEqual', 'toHaveLength'].includes(matcher)) regime = expected === 0 || Array.isArray(expected) && expected.length === 0;
          if (!expectation.negated && ['toContain', 'toContainEqual', 'toThrow'].includes(matcher)) regime = nonzero(expected);
          if (!expectation.negated && matcher === 'toMatch') {
            if (typeof expected === 'string') regime = expected.length > 0;
            const pattern = node.arguments[0];
            if (pattern && pattern.kind === ts.SyntaxKind.RegularExpressionLiteral) {
              const last = pattern.text.lastIndexOf('/');
              const expression = new RegExp(pattern.text.slice(1, last), pattern.text.slice(last + 1));
              regime = !expression.test('');
            }
          }
          const assertion = { filename, line, matcher, subject, name: typeof message === 'string' && message.length > 0 ? message : subject, regime, scope: scope.name, scopeLine: source.getLineAndCharacterOfPosition(scope.node.getStart(source)).line + 1, annotationLine: scope.annotationLine ?? 1, references: [...scope.references ?? []], companions: [] };
          scope.assertions.push(assertion);
          assertions.push(assertion);
        }
      }
    }
    if (ts.isNewExpression(node) && (sceneImports.has(node.expression.getText(source)) || stateConstructors.has(node.expression.getText(source)))) scope.runtime = true;
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && productBindings.has(node.expression.text)) scope.modules.add(productBindings.get(node.expression.text));
    ts.forEachChild(node, item => visit(item, scope));
  }
  visit(source, root);

  function available(scope, seen = new Set()) {
    if (seen.has(scope)) return [];
    seen.add(scope);
    return [...scope.assertions.filter(assertion => assertion.regime), ...[...scope.calls].flatMap(name => helpers.has(name) ? available(helpers.get(name), seen) : [])];
  }
  const failures = [];
  for (const scope of scopes) {
    let companions = available(scope);
    // A nested callback runs within the enclosing test or helper.
    for (let parent = scope.parent; parent && parent !== root; parent = parent.parent) companions = [...companions, ...available(parent)];
    const callers = scopes.filter(caller => caller !== scope && caller.calls.has(scope.name));
    if (callers.length > 0 && callers.every(caller => available(caller).length > 0)) companions = [...companions, ...callers.flatMap(caller => available(caller))];
    for (const assertion of scope.assertions) {
      for (let owner = scope.parent; owner && owner !== root; owner = owner.parent) assertion.references.push(...owner.references ?? []);
      assertion.companions = companions.map(companion => ({ name: companion.name, line: companion.line, matcher: companion.matcher }));
      assertion.status = assertion.regime || companions.length > 0 ? 'SAFE' : 'DEGENERATE-RISK';
      if (assertion.status === 'DEGENERATE-RISK') failures.push(assertion);
    }
  }
  function runtime(scope, seen = new Set()) {
    if (seen.has(scope)) return false;
    seen.add(scope);
    return scope.runtime || [...scope.calls].some(name => helpers.has(name) && runtime(helpers.get(name), seen));
  }
  function stateSetup(scope) {
    for (let owner = scope.parent; owner; owner = owner.parent) if (owner.runtime || scopes.some(candidate => candidate.parent === owner && candidate.hook && runtime(candidate))) return true;
    return false;
  }
  function executedModules(scope, seen = new Set()) {
    if (seen.has(scope)) return [];
    seen.add(scope);
    return [...scope.modules, ...[...scope.calls].flatMap(name => helpers.has(name) ? executedModules(helpers.get(name), seen) : [])];
  }
  const tests = scopes.filter(scope => scope.test).map(scope => {
    const modules = executedModules(scope);
    for (let owner = scope.parent; owner; owner = owner.parent) {
      modules.push(...owner.modules);
      for (const setup of scopes.filter(candidate => candidate.parent === owner && candidate.hook)) modules.push(...executedModules(setup));
    }
    return { name: scope.test, runtime: runtime(scope) || stateSetup(scope), companions: available(scope).map(row => row.name), modules: [...productClosure(modules)] };
  });
  const runtimeTests = tests.filter(test => test.runtime);
  const pairings = [...text.matchAll(/@lab-runtime\s+(\S+)#([^\n]+)\n/g)].map(match => ({ file: match[1], test: match[2].trim() }));
  const expectedFailures = scopes.filter(scope => scope.test && scope.expectedFailure).map(scope => ({ filename, line: scope.annotationLine, test: scope.test, blocker: scope.blocker }));
  return { filename, assertions, failures, runtimeTests, tests, productModules: [...productModules], pairings, expectedFailures, pureOnly: productImports && assertions.length > 0 && runtimeTests.length === 0 };
}

function scanFiles(directory) {
  const files = fs.readdirSync(directory).filter(name => name.endsWith('.ts')).sort();
  const rows = files.map(name => scanSource(fs.readFileSync(path.join(directory, name), 'utf8'), path.join(directory, name)));
  const pairingFailures = [];
  const expectedFailures = rows.flatMap(row => row.expectedFailures);
  for (const row of expectedFailures.filter(row => row.blocker === null)) pairingFailures.push({ filename: row.filename, reason: `Expected failure ${row.test} has no named owner thread.` });
  for (const row of rows) for (const assertion of row.failures) for (const reference of assertion.references) {
    const targetPath = path.resolve(path.dirname(row.filename), reference.file);
    const target = rows.find(candidate => path.resolve(candidate.filename) === targetPath);
    const sameFile = target === row;
    const observation = target?.tests.find(test => test.name === reference.test && test.companions.length > 0 && (sameFile || test.runtime && row.productModules.some(module => test.modules.includes(module))));
    if (observation) {
      assertion.status = 'SAFE';
      assertion.companions.push({ name: `${reference.file}#${reference.test}`, line: 1, matcher: 'named-case' });
    } else pairingFailures.push({ filename: row.filename, target: reference.file, test: reference.test, reason: 'The named companion has no positive observation in its execution scope.' });
  }
  for (const row of rows.filter(row => row.pureOnly)) {
    let valid = false;
    for (const pairing of row.pairings) {
      const targetPath = path.resolve(path.dirname(row.filename), pairing.file);
      const target = rows.find(candidate => path.resolve(candidate.filename) === targetPath);
      const observed = target?.runtimeTests.find(test => test.name === pairing.test && test.companions.length > 0 && row.productModules.some(module => test.modules.includes(module)));
      if (observed) valid = true;
      else pairingFailures.push({ filename: row.filename, target: pairing.file, test: pairing.test, reason: 'The named case has no runtime observation with a regime assertion.' });
    }
    if (!valid && row.pairings.length === 0) pairingFailures.push({ filename: row.filename, reason: 'Pure-only product tests require a named state-driven case.' });
  }
  return { files: rows.length, assertions: rows.flatMap(row => row.assertions), failures: rows.flatMap(row => row.failures.filter(assertion => assertion.status === 'DEGENERATE-RISK')), pairingFailures, expectedFailures, pureOnlyFiles: rows.filter(row => row.pureOnly).map(row => row.filename) };
}

module.exports = { scanSource, scanFiles };
if (require.main === module) {
  const report = scanFiles(path.resolve(process.argv[2] || path.join(__dirname, '../../tests')));
  for (const row of report.failures) console.error(`${row.filename}:${row.line} DEGENERATE-RISK ${row.matcher}: ${row.name}`);
  for (const row of report.pairingFailures) console.error(`${row.filename}: PURE-ONLY ${row.reason}`);
  for (const row of report.expectedFailures) console.warn(`${row.filename}:${row.line} EXPECTED-FAILURE ${row.test}: @thread:${row.blocker}. Vitest must fail if this case starts to pass.`);
  console.log(`LAB META: files=${report.files}, assertions=${report.assertions.length}, missingCompanions=${report.failures.length}, missingRuntimePairings=${report.pairingFailures.length}`);
  process.exitCode = report.failures.length > 0 || report.pairingFailures.length > 0 ? 1 : 0;
}
