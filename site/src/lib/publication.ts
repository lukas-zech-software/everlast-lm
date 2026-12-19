export function selectPublished<
  T extends { id: string; data: { published: Date; draft?: boolean } },
>(entries: T[]): T[] {
  return entries
    .filter(({ data }) => data.draft === false)
    .sort(
      (left, right) =>
        right.data.published.getTime() - left.data.published.getTime() ||
        left.id.localeCompare(right.id),
    );
}
