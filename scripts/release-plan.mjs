/** Decide si hay que publicar una versión. Sin git ni red: se puede probar. */

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const TAG_RE = /^v(\d+\.\d+\.\d+)$/;

export function isSemver(version) {
  return typeof version === 'string' && VERSION_RE.test(version);
}

export function versionFromTag(tag) {
  if (typeof tag !== 'string') return null;
  const match = TAG_RE.exec(tag.trim());
  return match ? match[1] : null;
}

export function tagFromRef(ref) {
  if (typeof ref !== 'string') return null;
  if (ref.startsWith('refs/tags/')) return ref.slice('refs/tags/'.length);
  return null;
}

/**
 * @param {object} input
 * @param {string} input.ref
 * @param {string} input.packageVersion
 * @param {string|null} [input.previousPackageVersion]
 * @param {boolean} [input.releaseExists]
 * @param {boolean} [input.tagExists]
 */
export function planRelease(input) {
  const ref = input.ref || '';
  const packageVersion = input.packageVersion;
  const releaseExists = Boolean(input.releaseExists);
  const tagExists = Boolean(input.tagExists);
  const tag = tagFromRef(ref);

  if (!isSemver(packageVersion)) {
    return fail(`La versión de package.json no es válida: ${JSON.stringify(packageVersion)}. Usa el formato 1.2.3.`);
  }

  if (tag) {
    const tagVersion = versionFromTag(tag);
    if (!tagVersion) {
      return fail(`La etiqueta ${tag} no tiene el formato v1.2.3.`);
    }
    if (tagVersion !== packageVersion) {
      return fail(
        `La etiqueta ${tag} no coincide con package.json (${packageVersion}). Corrige la versión o la etiqueta antes de publicar.`
      );
    }
    if (releaseExists) {
      return skip(packageVersion, `La versión ${packageVersion} ya está publicada.`);
    }
    return release(packageVersion, false, `Publicar ${packageVersion} a partir de la etiqueta ${tag}.`);
  }

  if (ref !== 'refs/heads/main') {
    return skip(packageVersion, 'Este evento no es un push a main ni una etiqueta v*.');
  }

  const previous = input.previousPackageVersion;
  if (!previous) {
    return skip(packageVersion, 'No se ha podido leer la versión anterior de package.json; no se publica.');
  }
  if (!isSemver(previous)) {
    return fail(`La versión anterior de package.json no es válida: ${JSON.stringify(previous)}.`);
  }
  if (previous === packageVersion) {
    return skip(packageVersion, `La versión de package.json sigue siendo ${packageVersion}; no se publica.`);
  }
  if (releaseExists) {
    return skip(packageVersion, `La versión ${packageVersion} ya está publicada.`);
  }
  return release(
    packageVersion,
    !tagExists,
    tagExists
      ? `La versión ha pasado de ${previous} a ${packageVersion} y la etiqueta ya existe; se publica si aún no hay release.`
      : `La versión ha pasado de ${previous} a ${packageVersion}; se crea la etiqueta v${packageVersion} y se publica.`
  );
}

function skip(version, reason) {
  return { ok: true, shouldRelease: false, createTag: false, version, reason, error: null };
}

function release(version, createTag, reason) {
  return { ok: true, shouldRelease: true, createTag, version, reason, error: null };
}

function fail(error) {
  return { ok: false, shouldRelease: false, createTag: false, version: null, reason: null, error };
}
