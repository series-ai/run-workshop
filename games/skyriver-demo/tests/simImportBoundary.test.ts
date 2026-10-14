import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = resolve(project, 'src');
const STARTUP_MODULES = new Set(['render/citySnapshotLoader.ts', 'render/citySnapshotCodec.ts', 'world/authorityBytes.ts']);
const ROOTS = ['sim/runtime.ts', 'sim/session.ts', 'sim/derive.ts'] as const;

function valueImports(path: string, source: string): readonly string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true), edges: string[] = [];
  const literal = (value: ts.Node | undefined): string => {
    if (value === undefined || !ts.isStringLiteralLike(value)) throw new Error(`SIM_IMPORT_NONLITERAL:${path}`);
    return value.text;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause, bindings = clause?.namedBindings;
      const hasValue = clause === undefined || (!clause.isTypeOnly && (clause.name !== undefined || bindings === undefined
        || ts.isNamespaceImport(bindings) || bindings.elements.length === 0 || bindings.elements.some(element => !element.isTypeOnly)));
      if (hasValue) edges.push(literal(node.moduleSpecifier));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      const clause = node.exportClause;
      if (!node.isTypeOnly && (clause === undefined || ts.isNamespaceExport(clause)
        || clause.elements.length === 0 || clause.elements.some(element => !element.isTypeOnly))) edges.push(literal(node.moduleSpecifier));
    } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
      edges.push(literal(node.moduleReference.expression));
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      edges.push(literal(node.arguments[0]));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return edges;
}

interface SourceGraph {
  read(path: string): string;
  resolve(from: string, specifier: string): string | undefined;
}
function inspectBoundary(graph: SourceGraph, roots: readonly string[]): ReadonlySet<string> {
  const reached = new Set<string>();
  const visit = (path: string, chain: readonly string[]): void => {
    if (STARTUP_MODULES.has(path)) throw new Error(`SIM_STARTUP_IMPORT:${[...chain, path].join(' -> ')}`);
    if (reached.has(path)) return;
    reached.add(path);
    for (const specifier of valueImports(path, graph.read(path))) {
      if (specifier === 'three' || specifier.startsWith('three/')) throw new Error(`SIM_THREE_IMPORT:${[...chain, path, specifier].join(' -> ')}`);
      const target = graph.resolve(path, specifier);
      if (target !== undefined) visit(target, [...chain, path]);
    }
  };
  roots.forEach(root => visit(root, []));
  return reached;
}

function actualSourceGraph(): SourceGraph {
  const config = ts.readConfigFile(resolve(project, 'tsconfig.json'), ts.sys.readFile);
  if (config.error) throw new Error('SIM_IMPORT_CONFIG');
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, project);
  if (parsed.errors.length > 0) throw new Error('SIM_IMPORT_CONFIG');
  const options = parsed.options;
  return {
    read: path => readFileSync(resolve(sourceRoot, path), 'utf8'),
    resolve(from, specifier) {
      const resolution = ts.resolveModuleName(specifier, resolve(sourceRoot, from), options, ts.sys).resolvedModule;
      if (resolution === undefined) throw new Error(`SIM_IMPORT_UNRESOLVED:${from}:${specifier}`);
      const path = relative(sourceRoot, resolution.resolvedFileName).split('\\').join('/');
      return path === '..' || path.startsWith('../') || isAbsolute(path) ? undefined : path;
    },
  };
}

function controlGraph(sources: Readonly<Record<string, string>>): SourceGraph {
  return {
    read(path) { const source = sources[path]; if (source === undefined) throw new Error(`SIM_CONTROL_SOURCE:${path}`); return source; },
    resolve(from, specifier) {
      if (!specifier.startsWith('.')) return undefined;
      const path = relative('/', resolve('/', dirname(from), specifier)).split('\\').join('/');
      const target = path.endsWith('.ts') ? path : path + '.ts';
      if (!STARTUP_MODULES.has(target) && sources[target] === undefined) throw new Error(`SIM_IMPORT_UNRESOLVED:${from}:${specifier}`);
      return target;
    },
  };
}

describe('D3 independent simulation import boundary', () => {
  it('keeps startup and Three out of the actual runtime closure and reaches the physical recipe and schema', () => {
    const reached = inspectBoundary(actualSourceGraph(), ROOTS);
    expect(reached.size, 'boundary reached module population').toBeGreaterThan(0);
    expect(reached.has('world/cityGeometry.ts')).toBe(true);
    expect(reached.has('render/citySnapshotSchema.ts')).toBe(true);
  });

  it.each([...STARTUP_MODULES])('rejects a direct value import of %s', target => {
    expect(STARTUP_MODULES.size, 'startup module count').toBeGreaterThan(0);
    const graph = controlGraph({ 'sim/runtime.ts': `import '../${target.replace(/\.ts$/, '')}';` });
    expect(() => inspectBoundary(graph, ['sim/runtime.ts'])).toThrow(`SIM_STARTUP_IMPORT:sim/runtime.ts -> ${target}`);
  });

  it('rejects a transitive value re-export and reports the full path', () => {
    const graph = controlGraph({ 'sim/runtime.ts': "import '../world/bridge';", 'world/bridge.ts': "export { decodeCityGraph } from '../render/citySnapshotCodec';" });
    expect(() => inspectBoundary(graph, ['sim/runtime.ts'])).toThrow('SIM_STARTUP_IMPORT:sim/runtime.ts -> world/bridge.ts -> render/citySnapshotCodec.ts');
  });

  it('rejects literal dynamic startup imports and nonliteral module choices', () => {
    const graph = controlGraph({ 'sim/runtime.ts': "async function load() { return import('../world/authorityBytes'); }" });
    expect(() => inspectBoundary(graph, ['sim/runtime.ts'])).toThrow('SIM_STARTUP_IMPORT');
    expect(() => valueImports('sim/runtime.ts', 'async function load(name: string) { return import(name); }')).toThrow('SIM_IMPORT_NONLITERAL');
  });

  it('rejects Three imports through each runtime module form', () => {
    for (const source of ["import * as THREE from 'three';", "export * from 'three/addons/controls/OrbitControls.js';", "const load = () => import('three');", "const THREE = require('three');", "import THREE = require('three');"]) {
      expect(() => inspectBoundary(controlGraph({ 'sim/runtime.ts': source }), ['sim/runtime.ts'])).toThrow('SIM_THREE_IMPORT');
    }
  });

  it('ignores explicit type-only edges but keeps mixed and default value imports', () => {
    expect(valueImports('sim/runtime.ts', "import type { X } from '../render/citySnapshotLoader'; import { type Y } from 'three'; export type { Z } from '../render/citySnapshotCodec';")).toEqual([]);
    expect(valueImports('sim/runtime.ts', "import { type X, run } from '../render/citySnapshotLoader'; import run, { type Y } from '../render/citySnapshotCodec';")).toEqual(['../render/citySnapshotLoader', '../render/citySnapshotCodec']);
  });

  it('rejects unresolved local imports and terminates real module cycles', () => {
    expect(() => inspectBoundary(controlGraph({ 'sim/runtime.ts': "import '../world/missing';" }), ['sim/runtime.ts'])).toThrow('SIM_IMPORT_UNRESOLVED');
    const reached = inspectBoundary(controlGraph({ 'sim/runtime.ts': "import '../world/loop';", 'world/loop.ts': "export * from '../sim/runtime';" }), ['sim/runtime.ts']);
    expect([...reached]).toEqual(['sim/runtime.ts', 'world/loop.ts']);
  });
});
