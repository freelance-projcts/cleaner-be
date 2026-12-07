const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export function parsePositiveInt(value: string | null, fallback: number, max?: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return max ? Math.min(parsed, max) : parsed;
}

export interface Pagination {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

/** Read `page` / `pageSize` query params (defaults 1 / 20, pageSize capped at 100). */
export function getPagination(searchParams: URLSearchParams): Pagination {
  const page = parsePositiveInt(searchParams.get("page"), 1);
  const pageSize = parsePositiveInt(searchParams.get("pageSize"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function paginated<T>(items: T[], total: number, { page, pageSize }: Pagination): Paginated<T> {
  return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

/** The `search` (or `q`) query param, trimmed - undefined when absent/blank. */
export function getSearch(searchParams: URLSearchParams): string | undefined {
  return (searchParams.get("search") ?? searchParams.get("q"))?.trim() || undefined;
}
