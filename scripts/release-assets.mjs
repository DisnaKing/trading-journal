/** Comprueba que una versión tiene una sola release con los tres ficheros del actualizador. */

export const REQUIRED_ASSETS = (version) => [
  'latest.yml',
  `Trading-Journal-Setup-${version}.exe`,
  `Trading-Journal-Setup-${version}.exe.blockmap`,
];

export function releasesForTag(releases, version) {
  const tag = `v${version}`;
  return (releases || []).filter((release) => release && release.tag_name === tag);
}

export function missingAssets(release, version) {
  const names = new Set((release?.assets || []).map((asset) => asset.name));
  return REQUIRED_ASSETS(version).filter((name) => !names.has(name));
}

/**
 * Distingue tres casos:
 * - 2 o más releases con la misma etiqueta: error, hay que fallar.
 * - una sola release incompleta o en borrador: todavía no está publicada; se puede reutilizar.
 * - una sola release publicada con los tres ficheros: ya está publicada.
 */
export function assessPublishedRelease(releases, version) {
  const matches = releasesForTag(releases, version);
  if (matches.length === 0) {
    return { ok: true, published: false, existingId: null, reason: `Todavía no hay release v${version}.` };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      published: false,
      existingId: null,
      reason:
        `Hay ${matches.length} releases con la etiqueta v${version} (ids ${matches.map((r) => r.id).join(', ')}). ` +
        'GitHub solo sirve una de ellas, así que el actualizador puede no encontrar latest.yml ni el instalador.',
    };
  }
  const release = matches[0];
  const missing = missingAssets(release, version);
  if (release.draft || missing.length) {
    const detail = release.draft
      ? 'sigue en borrador'
      : `está incompleta: faltan ${missing.join(', ')}`;
    return {
      ok: true,
      published: false,
      existingId: release.id,
      reason: `La release v${version} ${detail}; se reutilizará para completar los ficheros.`,
    };
  }
  return {
    ok: true,
    published: true,
    existingId: release.id,
    reason: `La versión ${version} ya está publicada con los tres ficheros.`,
  };
}
