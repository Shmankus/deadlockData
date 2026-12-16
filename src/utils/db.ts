// Runs SQL on the local DuckDB database through the dev server (see
// server/duckdbApi.ts). Use $1, $2, ... placeholders and pass values in
// `params` instead of building SQL strings from user input.

export type QueryResult<Row> = {
  columns: string[];
  rows: Row[];
  /** True when the result had more rows than the server's limit and was cut off. */
  truncated: boolean;
};

export async function query<Row = Record<string, unknown>>(
  queryType: string,
  sql: string,
  params?: unknown[],
  signal?: AbortSignal,
): Promise<QueryResult<Row>> {
  const url = `/api/query/${encodeURIComponent(queryType)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sql, params }),
    signal,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as QueryResult<Row>;
}
