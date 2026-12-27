import pg from "pg";

const quoted = (name) => `"${name.replace(/"/g, '""')}"`;

/** One connection with a fast way in for many rows. */
export function database(connectionString) {
  const client = new pg.Client({ connectionString });
  let connected;
  const query = async (...args) => { await (connected ??= client.connect()); return client.query(...args); };
  const types = new Map();
  const typesOf = async (table) => {
    if (!types.has(table)) {
      const { rows } = await query(
        "select attname, format_type(atttypid, atttypmod) as type from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped",
        [quoted(table)],
      );
      types.set(table, new Map(rows.map(({ attname, type }) => [attname, type])));
    }
    return types.get(table);
  };
  return {
    query,
    begin: () => query("begin"),
    commit: () => query("commit"),
    end: async () => { if (connected) await client.end(); },
    /** Inserts `rows`, arrays in the order of `columns`. `after` is for ON CONFLICT or RETURNING. */
    async rows(table, columns, rows, after = "") {
      const type = await typesOf(table);
      for (const column of columns) if (!type.has(column)) throw new Error(`${table} has no column ${column}`);
      const picked = columns.map((c, i) => `(r->>${i})::${type.get(c)}`);
      const back = [];
      for (let at = 0; at < rows.length; at += 5000) {
        const chunk = rows.slice(at, at + 5000).map((row) =>
          row.map((v) => (Array.isArray(v) ? `{${v.map((x) => JSON.stringify(String(x))).join(",")}}` : v ?? null)));
        const result = await query(
          `insert into ${quoted(table)} (${columns.map(quoted).join(",")}) select ${picked.join(",")} from json_array_elements($1::json) r ${after}`,
          [JSON.stringify(chunk)],
        );
        back.push(...result.rows);
      }
      return back;
    },
  };
}
