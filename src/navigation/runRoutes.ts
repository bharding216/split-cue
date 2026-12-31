/** Open a completed activity, optionally with the name already known for the header. */
export function runDetailsHref(id: string, name?: string | null): string {
  const trimmed = name?.trim();
  if (!trimmed) return `/run/${id}`;
  return `/run/${id}?name=${encodeURIComponent(trimmed)}`;
}

export function firstSearchParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}
