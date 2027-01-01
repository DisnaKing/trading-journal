/** Permite a node --test resolver imports TypeScript sin extensión (`./calc`). */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      err &&
      err.code === 'ERR_MODULE_NOT_FOUND' &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[cm]?[jt]sx?$/.test(specifier)
    ) {
      for (const ext of ['.ts', '.tsx', '.mts', '.js']) {
        try {
          return await nextResolve(specifier + ext, context);
        } catch {
          /* probar la siguiente extensión */
        }
      }
    }
    throw err;
  }
}
