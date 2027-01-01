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

export function assessPublishedRelease(releases, version) {
  const matches = releasesForTag(releases, version);
  if (matches.length === 0) {
    return { ok: true, published: false, reason: `Todavía no hay release v${version}.` };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      published: false,
      reason:
        `Hay ${matches.length} releases con la etiqueta v${version} (ids ${matches.map((r) => r.id).join(', ')}). ` +
        'GitHub solo sirve una de ellas, así que el actualizador puede no encontrar latest.yml ni el instalador.',
    };
  }
  const release = matches[0];
  if (release.draft) {
    return { ok: false, published: false, reason: `La release v${version} sigue en borrador.` };
  }
  const missing = missingAssets(release, version);
  if (missing.length) {
    return {
      ok: false,
      published: false,
      reason: `La release v${version} está incompleta: faltan ${missing.join(', ')}.`,
    };
  }
  return { ok: true, published: true, reason: `La versión ${version} ya está publicada con los tres ficheros.` };
}
