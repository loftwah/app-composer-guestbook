// Optional filter on the public provider list. No content or authority travels
// with the identifiers. Keep the same approval and lineage predicates.
export function itemSelection(req: Request): string[] | null {
  const value = req.headers.get("Guestbook-Item-Ids");
  if (value === null) return [];
  if (value.length > 64 * 65 - 1) return null;
  const ids = value.split(",");
  return ids.length <= 64 && ids.every((id) => /^[A-Za-z0-9-]{1,64}$/.test(id))
    ? ids
    : null;
}

// Echo only caller-supplied IDs. A hidden item and a nonexistent one must
// return the same result. Omit this field on ordinary paginated lists.
export function selectionResult(ids: string[], items: { id: string }[]) {
  if (!ids.length) return {};
  const available = new Set(items.map((item) => item.id));
  return { unavailableIds: [...new Set(ids)].filter((id) => !available.has(id)) };
}
