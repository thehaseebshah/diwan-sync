import { test } from "node:test";
import assert from "node:assert/strict";
import { vault } from "./core.ts";
import { relay } from "./relay.mjs";
import { empty, sync, rememberMove } from "./sync.ts";
import { fingerprint } from "./remote.ts";
const client = await vault();
function model(t) {
  const r = relay();
  t.after(() => r.close());
  r.page = async (_, after) => r.changes(after).slice(0, 64);
  function device() {
    const files = new Map(),
      activity = [];
    let state = empty();
    const disk = {
      list: () => [...files.keys()],
      read: async (p) => files.get(p) ?? null,
      replace: async (p, hash, data) => {
        const old = files.get(p);
        assert.equal(old ? await fingerprint(old) : null, hash);
        if (data) files.set(p, data);
        else files.delete(p);
      },
    };
    return {
      files,
      activity,
      disk,
      edit: (p, text) => files.set(p, Buffer.from(text)),
      text: (p) => Buffer.from(files.get(p)).toString(),
      run: (approve, remote = r, moves, review) =>
        sync(
          client,
          remote,
          disk,
          structuredClone(state),
          async (s) => {
            state = structuredClone(s);
          },
          approve,
          undefined,
          (...entry) => activity.push(entry),
          moves,
          review,
        ),
    };
  }
  return { r, a: device(), b: device(), c: device() };
}
test("two notes exchange an occupied title via an archive rename", async (t) => {
  const { a, b, r } = model(t);
  a.edit("New.md", "new");
  a.edit("Title.md", "original");
  await a.run();
  await b.run();
  const ids = r.changes(0).map((h) => h.file);
  const moves = new Map();
  rememberMove(moves, "Title.md", "Old.md");
  rememberMove(moves, "New.md", "Title.md");
  a.files.delete("New.md");
  a.edit("Old.md", "original");
  a.edit("Title.md", "edited");
  assert.deepEqual(await a.run(assert.fail, r, moves), []);
  assert.deepEqual(await b.run(assert.fail), []);
  assert.equal(b.text("Old.md"), "original");
  assert.equal(b.text("Title.md"), "edited");
  assert.equal(b.files.size, 2);
  assert.deepEqual(
    r
      .changes(0)
      .slice(2)
      .map((h) => h.file),
    ids.reverse(),
  );
});
test("a peer reuses a title across two separate syncs while offline here", async (t) => {
  const { a, b, r } = model(t);
  a.edit("A.md", "1");
  a.edit("B.md", "2");
  await a.run();
  await b.run();
  a.files.delete("A.md");
  a.edit("Old.md", "1");
  await a.run();
  a.files.delete("B.md");
  a.edit("A.md", "2");
  await a.run();
  assert.deepEqual(await b.run(assert.fail), []);
  assert.equal(b.text("Old.md"), "1");
  assert.equal(b.text("A.md"), "2");
  assert.equal(b.files.size, 2);
});

test("rename while two incompatible versions exist never starts a second history", async (t) => {
  const { a, b, r } = model(t);
  a.edit("A.md", "base");
  await a.run();
  await b.run();
  a.edit("A.md", "left");
  b.edit("A.md", "right");
  await a.run();
  await b.run();
  b.files.delete("A.md");
  b.edit("B.md", "right edited");
  await b.run(assert.fail, r, new Map([["A.md", "B.md"]]));
  await b.run(assert.fail);
  assert.equal(new Set(r.changes(0).map((x) => x.file)).size, 1);
  assert.equal(r.heads().length, 2);
  assert.equal(b.text("B.md"), "right edited");
  assert.equal(b.files.size, 1);
});
test("rename and edit plus concurrent edit on another line converge", async (t) => {
  const { a, b, r } = model(t);
  a.edit("A.md", "one\ntwo\nthree\n");
  await a.run();
  await b.run();
  a.edit("A.md", "1\ntwo\nthree\n");
  await a.run();
  b.files.delete("A.md");
  b.edit("B.md", "one\ntwo\n3\n");
  await b.run(assert.fail, r, new Map([["A.md", "B.md"]]));
  await a.run();
  await b.run();
  for (const d of [a, b]) {
    assert.deepEqual([...d.files.keys()], ["B.md"]);
    assert.equal(d.text("B.md"), "1\ntwo\n3\n");
  }
  assert.equal(r.heads().length, 1);
});

test("reused title survives lost acknowledgment and receiver suspension mid-move", async (t) => {
  const { a, b, r } = model(t);
  a.edit("Title.md", "old");
  a.edit("New.md", "new");
  await a.run();
  await b.run();
  const moves = new Map([
    ["Title.md", "Archive.md"],
    ["New.md", "Title.md"],
  ]);
  a.edit("Archive.md", "old");
  a.edit("Title.md", "new");
  a.files.delete("New.md");
  const lost = {
    ...r,
    commit: async (...args) => {
      await r.commit(...args);
      throw Error("lost");
    },
  };
  await assert.rejects(a.run(assert.fail, lost, moves), /lost/);
  assert.deepEqual(await a.run(assert.fail, r, moves), []);
  const replace = b.disk.replace;
  b.disk.replace = async (...args) => {
    await replace(...args);
    throw Error("sleep");
  };
  await assert.rejects(b.run(assert.fail), /sleep/);
  b.disk.replace = replace;
  assert.deepEqual(await b.run(assert.fail), []);
  assert.equal(b.text("Archive.md"), "old");
  assert.equal(b.text("Title.md"), "new");
  assert.equal(b.files.size, 2);
  assert.equal(r.changes(0).length, 4);
});
test("a missing conflict and an unrecognized draft stay separate from fresh uploads", async (t) => {
  const { a, b, r } = model(t);
  a.edit("A.md", "base");
  await a.run();
  await b.run();
  a.edit("A.md", "left");
  b.edit("A.md", "right");
  await a.run();
  await b.run();
  b.files.delete("A.md");
  b.edit("B.md", "right edited");
  assert.match((await b.run()).join(), /competing/);
  assert.equal(new Set(r.changes(0).map((row) => row.file)).size, 1);
  assert.equal(b.text("B.md"), "right edited");
});

test("a new edit descended from one parent of a prior merge finds its base", async (t) => {
  const { a, r } = model(t);
  a.edit("A.md", "a\nb\nc\n");
  await a.run();
  const root = r.heads()[0];
  async function send(parents, content) {
    const w = await client.prepare(
      root.file,
      parents.map((p) => p.id),
      "A.md",
      Buffer.from(content),
    );
    await client.push(r, w);
    return w.revision;
  }
  const left = await send([root], "A\nb\nc\n"),
    right = await send([root], "a\nb\nC\n");
  await send([left, right], "A\nb\nC\n");
  await a.run();
  await send([left], "AA\nb\nc\n");
  assert.deepEqual(await a.run(), []);
  assert.equal(a.text("A.md"), "AA\nb\nC\n");
  assert.equal(r.heads().length, 1);
});
test("moving the replacement again keeps both original identities", async (t) => {
  const { a, b, r } = model(t);
  a.edit("A.md", "1");
  a.edit("B.md", "2");
  await a.run();
  await b.run();
  const moves = new Map();
  rememberMove(moves, "A.md", "Old.md");
  rememberMove(moves, "B.md", "A.md");
  rememberMove(moves, "A.md", "Final.md");
  a.files.clear();
  a.edit("Old.md", "1 edited");
  a.edit("Final.md", "2 edited");
  assert.deepEqual(await a.run(assert.fail, r, moves), []);
  assert.deepEqual(await b.run(), []);
  assert.equal(b.text("Old.md"), "1 edited");
  assert.equal(b.text("Final.md"), "2 edited");
  assert.equal(r.heads().length, 2);
});
