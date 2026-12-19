const MAX = 60;

/** Lowercase kebab-case ASCII slug, <= 60 chars; empty result -> fallback (AC-16). */
export function slugify(name: string, fallback: 'agent' | 'skill'): string {
  const s = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX)
    .replace(/-+$/g, '');
  return s || fallback;
}

/** Slugs unique within one export: collisions get `-2`, `-3`, ... (still <= 60 chars). */
export function uniqueSlugs(names: string[], fallback: 'agent' | 'skill'): string[] {
  const used = new Set<string>();
  return names.map((n) => {
    const base = slugify(n, fallback);
    let slug = base;
    for (let i = 2; used.has(slug); i++) {
      const suffix = `-${i}`;
      slug = base.slice(0, MAX - suffix.length).replace(/-+$/g, '') + suffix;
    }
    used.add(slug);
    return slug;
  });
}
