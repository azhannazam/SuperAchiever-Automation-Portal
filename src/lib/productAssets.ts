// Product brochures/slides live in the Supabase storage bucket "product-assets"
// as "<category>/<productId>-<brochure|slide>.<ext>".

/** "eliteplus-slide.pptx" -> { key: "eliteplus-slide", ext: "pptx" }; anything else -> null. */
export function parseAssetName(name: string): { key: string; ext: string } | null {
  const m = /^(.+-(?:brochure|slide))\.([A-Za-z0-9]+)$/.exec(name);
  return m ? { key: m[1], ext: m[2].toLowerCase() } : null;
}
