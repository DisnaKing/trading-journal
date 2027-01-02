const Module = require('module');

const typescript6 = require.resolve('typescript-for-eslint');
const resolveFilename = Module._resolveFilename;

// typescript-eslint aun no carga con TypeScript 7. El lint usa la API de TypeScript 6
// sin cambiar el compilador del proyecto.
Module._resolveFilename = function resolveTypescriptForEslint(request, parent, isMain, options) {
  if (request === 'typescript') return typescript6;
  return resolveFilename.call(this, request, parent, isMain, options);
};
