// Loads a module by path at run time (03a steps 15–19 component tests): the test files typecheck before the
// builder's module exists, and fail at import with "Failed to load url …" until it does (red for the right reason).
// Vitest resolves the `@/` alias for these dynamic imports too.
export async function loadExport<T>(spec: string, name: string): Promise<T> {
  const mod = (await import(/* @vite-ignore */ spec)) as Record<string, unknown>;
  const value = mod[name];
  if (value === undefined) throw new Error(`${spec} has no export "${name}"`);
  return value as T;
}
