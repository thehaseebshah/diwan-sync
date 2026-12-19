import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { renderNote } from './renderer/publish/render.ts';

test('release preserves the installed ID and ships notices in the bundle', async () => {
  const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
  assert.equal(manifest.id, 'diwan-independent');
  const js = await readFile('main.js', 'utf8');
  new Script(js);
  assert.ok(js.includes('Diwan ' + manifest.version + ' | GPL-3.0'));
  assert.ok(js.includes('Recent Files 1.7.9'));
  assert.ok((await readFile('styles.css')).length);
});

test('published Markdown retains Urdu, emphasis and footnotes', () => {
  const { html } = renderNote('**سلام** [^1]\n\n[^1]: Reference', () => null);
  assert.match(html, /<strong>سلام<\/strong>/);
  assert.match(html, /footnote/);
  assert.match(html, /Reference/);
});

import { rememberMove } from './sync.ts';

test('renames survive a restart and keep an intermediate upload linked', () => {
  const moves = new Map();
  rememberMove(moves, 'first.md', 'second.md');
  const restored = new Map(JSON.parse(JSON.stringify([...moves])));
  rememberMove(restored, 'second.md', 'third.md');
  assert.equal(restored.get('first.md'), 'third.md');
  assert.equal(restored.get('second.md'), 'third.md');
  rememberMove(restored, 'third.md', 'first.md');
  assert.equal(restored.has('first.md'), false);
  assert.equal(restored.get('third.md'), 'first.md');
});

test("connection reset recovery is limited to safe HTTPS sync operations",async()=>{
  const {retryable}=await import("./desktop-transport.ts");
  const reset=Error("net::ERR_CONNECTION_RESET");
  const test=(method,path,error=reset)=>retryable("https://vault.example/api/"+path,{method},error);
  assert.equal(test("POST","commit"),true);
  assert.equal(test("POST","missing"),true);
  assert.equal(test("GET","changes?after=7"),true);
  assert.equal(test("PUT","block/"+"b".repeat(64)),true);
  assert.equal(test("POST","settings"),false);
  assert.equal(test("POST","site/commit"),false);
  assert.equal(test("POST","commit",Error("ERR_CERT_INVALID")),false);
  assert.equal(retryable("http://localhost/api/commit",{method:"POST"},reset),false);
});

test("a fresh connection sends the original revision exactly once and never follows redirects", async () => {
  const {build}=await import("esbuild");
  const {EventEmitter}=await import("node:events");
  const {outputFiles}=await build({entryPoints:["desktop-transport.ts"],bundle:true,format:"cjs",platform:"node",write:false});
  const module={exports:{}};
  const writes=[];
  const request=(url,options,accept)=>{
    const req=new EventEmitter();
    req.setTimeout=()=>{};
    req.end=body=>{
      writes.push({url,options,body});
      const res=new EventEmitter();
      res.statusCode=writes.length===1?200:307;
      accept(res);
      res.emit("data",Buffer.from("123"));
      res.emit("end");
    };
    return req;
  };
  new Function("module","require",outputFiles[0].text)(module,name=>{
    assert.equal(name,"node:https");return {request};
  });
  const url="https://example.invalid/api/commit";
  const body=JSON.stringify({id:"original",parents:["previous"]});
  const headers={"Content-Type":"application/json"};
  const init={method:"POST",headers,body};
  assert.equal(await (await module.exports.freshRequest(url,init)).json(),123);
  assert.deepEqual(writes,[{url,options:{agent:false,method:"POST",headers},body}]);
  assert.equal((await module.exports.freshRequest(url,init)).status,307);
  assert.equal(writes.length,2);
});
