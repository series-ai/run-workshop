import deltas from '../fixtures/r43c-pane-shader-deltas.json';

/** Restore only the frozen pane grammar slices for historical shader checks. */
export function withoutR43cFacadeGrammar(source: string, key: string): string {
  const rows = key === 'towerVertex' ? deltas.towerVertex
    : key === 'towerFragment' ? deltas.towerFragment : [];
  for (const { approved } of rows) {
    if (source.split(approved).length !== 2) throw new Error(`R43C_PANE_DELTA_CHANGED:${key}`);
  }
  for (const { approved, original } of rows) source = source.replace(approved, original);
  return source;
}
