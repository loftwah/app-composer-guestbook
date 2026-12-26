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
