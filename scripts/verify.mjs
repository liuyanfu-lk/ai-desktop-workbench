import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
const require = createRequire(import.meta.url);
const { service } = require('../dist-electron/service.js');
const { subscribe } = require('../dist-electron/relay.js');
const { analyze, openDocuments } = require('../dist-electron/analysis.js');
const token = randomUUID();
const paths = ['events.jsonl', 'meeting.txt', 'guide.md'].map(n => path.resolve('samples', n));
const sample = await fs.readFile(paths[0], 'utf8');
const basic = async (docs) => analyze(docs, new AbortController().signal, async () => { });
async function setup(t, ms = 12) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-'));
    const start = () => service(path.join(dir, 'test.sqlite'), token, ms);
    const h = { server: await start(), start, dir };
    t.after(async () => { await h.server.close(); await fs.rm(dir, { recursive: true, force: true }); });
    h.req = async (route, method = 'GET', body, headers = {}) => fetch(h.server.url + '/api/' + route, { method, headers: { authorization: 'Bearer ' + token, ...headers }, body: body ? JSON.stringify(body) : undefined });
    h.api = async (...args) => { let res = await h.req(...args), val = await res.json(); assert.ok(res.ok, JSON.stringify(val.error)); return val; };
    h.stage = async () => h.api('stage', 'POST', { paths, sample: true });
    h.run = async () => { const { ticket } = await h.stage(); const key = randomUUID(); const { id } = await h.api('tasks', 'POST', { ticket, key }); return { id, key, ticket }; };
    h.done = async (id) => { await (await h.req('tasks/' + id + '/events')).text(); return h.api('tasks/' + id); };
    return h;
}
test('12s and one recording write, original line and source versions', async () => {
    const docs = await openDocuments(paths), r = await basic(docs);
    const g = r.devices[0].gaps[0];
    assert.equal(g.end.utc - g.start.utc, 12000);
    assert.equal(g.writes.length, 1);
    assert.equal(g.start.line, 4);
    assert.equal(g.end.line, 7);
    assert.ok(r.manual.length && r.notes.length);
    assert.equal(docs[1].version.length, 64);
});
test('remove recovery event, change file, history and citations stay pinned', async (t) => {
    const h = await setup(t), p = path.join(h.dir, '会议 A.jsonl');
    await fs.writeFile(p, sample);
    async function go() {
        const { ticket } = await h.api('stage', 'POST', { paths: [p] });
        const { id } = await h.api('tasks', 'POST', { ticket, key: randomUUID() });
        return h.done(id);
    }
    const a = await go();
    await fs.writeFile(p, sample.split('\n').filter(x => !x.includes('caption.up')).join('\n'));
    const b = await go();
    assert.notEqual(a.files[0].version, b.files[0].version);
    assert.equal(b.result.devices[0].gaps[0].end, undefined);
    assert.match(await h.api('tasks/' + b.id + '/report'), /恢复时间未知/);
    const md = await h.api('tasks/' + a.id + '/report');
    assert.match(md, /12 秒/);
    assert.match(md, /F1 · L7/);
    assert.ok(!md.includes(h.dir));
    assert.deepEqual(await h.api('tasks/' + a.id), a);
});
test('timezones, reverse order, invalid dates, malformed lines, duplicate, two devices', async (t) => {
    const h = await setup(t), p = path.join(h.dir, 'mixed.jsonl');
    const log = sample.split('\n').map(x => JSON.parse(x));
    const lines = [...log.reverse(), log[0], { ...log[3], device: 'B' }, { ...log[1], ts: '2026-02-30T08:10:20Z' }, { ...log[0], ts: '2026-05-18T01:00:00' }];
    lines[3].ts = '2026-05-18T02:03:24Z';
    await fs.writeFile(p, 'invalid\n' + lines.map(v => JSON.stringify(v)).join('\n'));
    const docs = await openDocuments([p]), r = await basic(docs);
    assert.equal(docs[0].issues.length, 3);
    assert.equal(r.duplicates, 1);
    assert.equal(r.devices.length, 2);
    assert.equal(r.devices[1].unpaired, 1);
    assert.equal(r.devices[0].gaps[0].writes.length, 1);
    assert.equal(r.devices[0].gaps[0].end.utc - r.devices[0].gaps[0].start.utc, 12000);
});
test('file validation, grant removal, revoked and forged tickets rejected', async (t) => {
    const h = await setup(t), p = path.join(h.dir, 'empty.txt');
    await fs.writeFile(p, '');
    await assert.rejects(openDocuments([p]));
    await assert.rejects(openDocuments([path.resolve('package.json')]));
    await fs.writeFile(p, Buffer.from([255, 0]));
    await assert.rejects(openDocuments([p]));
    const a = await h.stage();
    const b = await h.api('stage', 'POST', { ticket: a.ticket, index: 0 });
    assert.equal(b.files.length, 2);
    for (const ticket of ['invalid', a.ticket])
        assert.equal((await h.req('tasks', 'POST', { ticket, key: randomUUID() })).status, 400);
    const { id } = await h.api('tasks', 'POST', { ticket: b.ticket, key: randomUUID() });
    const v = await h.done(id);
    assert.equal(v.result.devices.length, 0);
    assert.equal(v.files.length, 2);
});
test('local API requires per-process credential, rejects browser origins', async (t) => {
    const h = await setup(t);
    for (const headers of [{ authorization: '' }, { origin: 'null' }])
        assert.equal((await h.req('tasks', 'GET', null, headers)).status, 403);
});
test('duplicate create, two-run cancellation isolation, single definitive terminal status', async (t) => {
    const h = await setup(t, 60), { id, key, ticket } = await h.run();
    assert.equal((await h.api('tasks', 'POST', { key, ticket })).id, id);
    const other = await h.run();
    for (let i = 0; i < 2; i++)
        assert.equal((await h.api('tasks/' + id + '/cancel', 'POST')).status, 'cancelled');
    assert.equal((await h.done(other.id)).status, 'done');
    assert.equal((await h.api('tasks/' + other.id + '/cancel', 'POST')).status, 'done');
    assert.equal((await h.api('tasks/' + id)).events.filter(e => e.type === 'cancelled').length, 1);
    assert.equal((await h.api('tasks')).length, 2);
});
test('SSE wire cut via local proxy, cursor resume and identical ordered events', async (t) => {
    const h = await setup(t, 85), { id } = await h.run(), cursors = [], got = [];
    const proxy = http.createServer(async (req, res) => {
        cursors.push(req.headers['last-event-id']);
        const up = await fetch(h.server.url + req.url, { headers: { authorization: req.headers.authorization, 'last-event-id': req.headers['last-event-id'] } });
        res.writeHead(up.status, { 'Content-Type': 'text/event-stream' });
        let str = '';
        for await (const c of up.body) {
            str += new TextDecoder().decode(c, { stream: true });
            if (cursors.length === 1 && str.includes('id: 2\n')) {
                res.end(str.split('id: 3\n')[0]);
                return;
            }
            if (cursors.length > 1) {
                res.write(c);
            }
        }
        res.end();
    });
    await new Promise(r => proxy.listen(0, '127.0.0.1', r));
    t.after(() => { proxy.close(); proxy.closeAllConnections(); });
    await subscribe('http://127.0.0.1:' + proxy.address().port, token, id, 0, AbortSignal.timeout(6000), e => { if (e.seq)
        got.push(e); });
    const snap = await h.api('tasks/' + id);
    console.log('Last-Event-ID:', cursors, 'received', got.length, 'expected', snap.events.length);
    assert.deepEqual(got, snap.events);
    assert.deepEqual(cursors, ['0', '2']);
    assert.equal(new Set(got.filter(e => e.tool).map(e => e.tool)).size, 5);
    for (const [cursor, status] of [['7', 204], ['8', 400], ['2x', 400], ['-1', 400]])
        assert.equal((await h.req('tasks/' + id + '/events', 'GET', null, { 'Last-Event-ID': cursor })).status, status);
});
test('database restart, interrupt pending task, retry separate run and delete', async (t) => {
    const h = await setup(t, 75), { id } = await h.run();
    await h.server.close();
    h.server = await h.start();
    const s = await h.api('tasks/' + id);
    assert.equal(s.status, 'interrupted');
    const retry = await h.api('tasks', 'POST', { retry: id, key: randomUUID() });
    assert.notEqual(id, retry.id);
    const finished = await h.done(retry.id);
    assert.equal(finished.status, 'done');
    await h.server.close();
    h.server = await h.start();
    assert.deepEqual(await h.api('tasks/' + retry.id), finished);
    await h.api('tasks/' + id, 'DELETE');
    assert.equal((await h.req('tasks/' + id)).status, 404);
});
