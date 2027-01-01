// Local reference for the storage contract. Blocks are stored as raw bytes.
import { DatabaseSync } from "node:sqlite";
export function relay(path = ":memory:", readOnly = false) {
  const db = new DatabaseSync(path, { readOnly });
  if (!readOnly)
    db.exec(`
 CREATE TABLE IF NOT EXISTS blocks(id TEXT PRIMARY KEY, box BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS revisions(seq INTEGER PRIMARY KEY, file TEXT NOT NULL, id TEXT UNIQUE NOT NULL, parents TEXT NOT NULL, box BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS heads(file TEXT, id TEXT PRIMARY KEY);
 CREATE INDEX IF NOT EXISTS by_file ON heads(file);
 `);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const decode = (r) => ({ ...r, parents: JSON.parse(r.parents) });
  const has = (id) => !!get("SELECT 1 FROM blocks WHERE id=?", id);
  return {
    close: () => db.close(),
    async missing(ids) {
      return ids.filter((id) => !has(id));
    },
    async putBlock(id, box) {
      run("INSERT INTO blocks VALUES(?,?) ON CONFLICT DO NOTHING", id, box);
    },
    async block(id) {
      const r = get("SELECT box FROM blocks WHERE id=?", id);
      if (!r) throw Error("Missing block");
      return r.box;
    },
    async commit({ file, id, parents, box }, ids) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const encoded = JSON.stringify(parents);
        const existing = get("SELECT * FROM revisions WHERE id=?", id);
        if (existing) {
          if (
            existing.file !== file ||
            existing.parents !== encoded ||
            !Buffer.from(box).equals(existing.box)
          )
            throw Error("Reused revision ID");
          db.exec("COMMIT");
          return existing.seq;
        }
        if (ids.some((id) => !has(id))) throw Error("Incomplete upload");
        if (
          new Set(parents).size !== parents.length ||
          parents.some(
            (p) =>
              !get("SELECT 1 FROM revisions WHERE file=? AND id=?", file, p),
          )
        )
          throw Error("Invalid ancestry");
        if (!parents.length && get("SELECT 1 FROM heads WHERE file=?", file))
          throw Error("File already exists");
        const seq = run(
          "INSERT INTO revisions(file,id,parents,box) VALUES(?,?,?,?)",
          file,
          id,
          encoded,
          box,
        ).lastInsertRowid;
        // Only supersede the exact heads the writer observed. Stale edits create siblings.
        for (const p of parents) run("DELETE FROM heads WHERE id=?", p);
        run("INSERT INTO heads VALUES(?,?)", file, id);
        db.exec("COMMIT");
        return seq;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
    heads(file) {
      const sql = "SELECT r.* FROM revisions r JOIN heads h ON h.id=r.id";
      return (
        file === undefined
          ? db.prepare(sql + " ORDER BY r.seq").all()
          : db.prepare(sql + " WHERE h.file=? ORDER BY r.seq").all(file)
      ).map(decode);
    },
    changes(after = 0) {
      return db
        .prepare("SELECT * FROM revisions WHERE seq>? ORDER BY seq LIMIT 128")
        .all(after)
        .map(decode);
    },
  };
}
