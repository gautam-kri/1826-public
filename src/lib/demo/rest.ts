/**
 * The part of PostgREST (Supabase's REST layer) that 1826 uses, as SQL. The
 * demo gives the real supabase-js a `fetch` that ends here instead of at a
 * server, so every query in the app runs unchanged against the in-process
 * Postgres (database.ts). Anything it does not know, it refuses out loud
 * rather than answering wrongly.
 *
 * Pure: a request and the tables' columns in, one parameterised statement out.
 * Table and column names are checked against the schema, and every value is a
 * parameter, so nothing in a request can become SQL.
 */

/** Each table's (or view's) columns and their Postgres types. */
export type Schema = Map<string, Map<string, string>>;

export interface RestRequest {
  method: string;
  table: string;
  query: URLSearchParams;
  /** The Prefer header, "" when there is none. */
  prefer: string;
  body: unknown;
}

export interface Statement {
  text: string;
  params: Array<string | null>;
  /** What the statement's one row, one column holds: the rows as JSON, a count, or nothing. */
  gives: "rows" | "count" | "nothing";
}

/** Supabase answers with a thousand rows at most, so the demo does too. */
const MAX_ROWS = 1000;

const COMPARE: Record<string, string> = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", like: "like", ilike: "ilike" };
const NOT_FILTERS = new Set(["select", "order", "limit", "offset", "on_conflict", "columns", "or"]);

export class Unsupported extends Error {}

/** Splits on commas that are not inside quotes or brackets: `a,"b,c",in.(1,2)`. */
export function splitList(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && quoted) {
      current += c + (text[++i] ?? "");
      continue;
    }
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "(") depth += 1;
    else if (!quoted && c === ")") depth -= 1;
    if (c === "," && !quoted && depth === 0) {
      out.push(current);
      current = "";
    } else current += c;
  }
  if (current !== "" || out.length > 0) out.push(current);
  return out;
}

const unquote = (v: string) => (v.startsWith('"') && v.endsWith('"') && v.length >= 2 ? v.slice(1, -1).replace(/\\(.)/g, "$1") : v);

export function toStatement(schema: Schema, request: RestRequest): Statement {
  const { method, table, query, prefer } = request;
  const columns = schema.get(table);
  if (!columns) throw new Unsupported(`there is no table called ${table}`);

  const params: Array<string | null> = [];
  const typeOf = (name: string): string => {
    const type = columns.get(name);
    if (!type) throw new Unsupported(`${table} has no column ${name}`);
    return type;
  };
  const ident = (name: string): string => {
    typeOf(name);
    return `"${name}"`;
  };
  /** A value as a typed parameter. Every parameter travels as text. */
  const param = (value: string | null, type: string): string => {
    params.push(value);
    return `$${params.length}::text::${type}`;
  };

  function condition(column: string, expression: string): string {
    const negated = expression.startsWith("not.");
    const rest = negated ? expression.slice(4) : expression;
    const dot = rest.indexOf(".");
    const op = dot < 0 ? rest : rest.slice(0, dot);
    const value = dot < 0 ? "" : rest.slice(dot + 1);
    const col = ident(column);
    const type = typeOf(column);

    let sql: string;
    const fts = /^fts(?:\((\w+)\))?$/.exec(op);
    if (fts) sql = `${col} @@ to_tsquery(${param(fts[1] ?? "english", "regconfig")}, ${param(value, "text")})`;
    else if (op === "is") {
      if (!["null", "true", "false"].includes(value)) throw new Unsupported(`is.${value}`);
      sql = `${col} is ${value}`;
    } else if (op === "in") {
      const values = splitList(value.replace(/^\(/, "").replace(/\)$/, "")).map(unquote);
      sql = values.length === 0 ? "false" : `${col} in (${values.map((v) => param(v, type)).join(", ")})`;
    } else if (op === "like" || op === "ilike") sql = `${col}::text ${op} ${param(value.replace(/\*/g, "%"), "text")}`;
    else if (COMPARE[op]) sql = `${col} ${COMPARE[op]} ${param(value, type)}`;
    else throw new Unsupported(`the filter ${op}`);
    return negated ? `not (${sql})` : sql;
  }

  function where(): string {
    const all: string[] = [];
    for (const [key, value] of query) {
      if (key === "or") {
        const parts = splitList(value.replace(/^\(/, "").replace(/\)$/, "")).map((part) => {
          const dot = part.indexOf(".");
          return condition(part.slice(0, dot), part.slice(dot + 1));
        });
        all.push(`(${parts.join(" or ")})`);
      } else if (!NOT_FILTERS.has(key)) all.push(condition(key, value));
    }
    return all.length > 0 ? ` where ${all.join(" and ")}` : "";
  }

  const selected = (): string => {
    const wanted = query.get("select") ?? "*";
    return wanted === "*" ? "*" : splitList(wanted).map((c) => ident(c.trim())).join(", ");
  };
  const asJson = (inner: string, cte = ""): string => `${cte}select coalesce(json_agg(r), '[]'::json)::text as out from (${inner}) r`;
  /** An insert, update or delete that hands back its rows when it was asked to. */
  const writing = (sql: string): Statement =>
    prefer.includes("return=representation")
      ? { text: asJson("select * from written", `with written as (${sql} returning ${selected()}) `), params, gives: "rows" }
      : { text: sql, params, gives: "nothing" };

  if (method === "HEAD") return { text: `select count(*)::text as out from "${table}"${where()}`, params, gives: "count" };

  if (method === "GET") {
    const order = (query.get("order") ?? "")
      .split(",")
      .filter(Boolean)
      .map((part) => {
        const [column, ...how] = part.split(".");
        const nulls = how.includes("nullsfirst") ? " nulls first" : how.includes("nullslast") ? " nulls last" : "";
        return `${ident(column)} ${how.includes("desc") ? "desc" : "asc"}${nulls}`;
      });
    const number = (name: string, fallback: number) => {
      const n = Number(query.get(name) ?? fallback);
      if (!Number.isInteger(n) || n < 0) throw new Unsupported(`${name}=${query.get(name)}`);
      return n;
    };
    const limit = Math.min(number("limit", MAX_ROWS), MAX_ROWS);
    const inner = `select ${selected()} from "${table}"${where()}${order.length > 0 ? ` order by ${order.join(", ")}` : ""} limit ${limit} offset ${number("offset", 0)}`;
    return { text: asJson(inner), params, gives: "rows" };
  }

  if (method === "DELETE") return writing(`delete from "${table}"${where()}`);

  /** A JSON value as text Postgres will read back as this column's type. */
  const encode = (value: unknown, type: string): string | null => {
    if (value === null || value === undefined) return null;
    if (type === "jsonb" || type === "json") return JSON.stringify(value);
    if (Array.isArray(value)) return `{${value.map((v) => JSON.stringify(v)).join(",")}}`;
    return String(value);
  };

  if (method === "PATCH") {
    const entries = Object.entries(request.body as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (entries.length === 0) throw new Unsupported("an update with nothing in it");
    const set = entries.map(([name, value]) => `${ident(name)} = ${param(encode(value, typeOf(name)), typeOf(name))}`).join(", ");
    return writing(`update "${table}" set ${set}${where()}`);
  }

  if (method === "POST") {
    const rows = (Array.isArray(request.body) ? request.body : [request.body]) as Array<Record<string, unknown>>;
    if (rows.length === 0) return { text: asJson(`select * from "${table}" limit 0`), params, gives: "rows" };
    const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    // In a list, a column one row leaves out is null unless the client asked for its default.
    const absent = prefer.includes("missing=default") ? "default" : "null";
    const values = rows.map((row) => `(${names.map((name) => (name in row ? param(encode(row[name], typeOf(name)), typeOf(name)) : absent)).join(", ")})`);
    let conflict = "";
    if (prefer.includes("resolution=")) {
      const target = splitList(query.get("on_conflict") ?? "").map((c) => ident(c.trim()));
      const update = names.map((name) => `${ident(name)} = excluded.${ident(name)}`).join(", ");
      conflict = ` on conflict (${target.join(", ")}) do ${prefer.includes("resolution=ignore-duplicates") ? "nothing" : `update set ${update}`}`;
    }
    return writing(`insert into "${table}" (${names.map(ident).join(", ")}) values ${values.join(", ")}${conflict}`);
  }

  throw new Unsupported(`the method ${method}`);
}
