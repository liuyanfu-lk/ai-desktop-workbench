import { conversations } from './agent';
import { availability } from './provider';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { analyze, openDocuments, markdown } from './analysis';
import type { Frame, Snapshot, Doc, Result, Status } from './shared';
type Staged = {
    docs: Doc[];
    sample: boolean;
};
type Input = {
    paths: string[];
    sample: boolean;
    ticket: string;
    key: string;
    index: number;
    retry: string;
    question:string;
};
const re = /^[a-zA-Z0-9-]{1,80}$/;
export async function service(file: string, token: string, pace = 150) {
    if (!token)
        throw Error('缺少启动授权');
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=2500;');
    db.exec('CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, request TEXT UNIQUE, origin TEXT, created INTEGER, title TEXT,sample INTEGER,status TEXT,lastSeq INTEGER,files TEXT,result TEXT);' +
        'CREATE TABLE IF NOT EXISTS frames(runId TEXT REFERENCES runs(id) ON DELETE CASCADE,seq INTEGER,payload TEXT,PRIMARY KEY(runId,seq))');
    const listeners = new Map<string, Set<http.ServerResponse>>();
    const controllers = new Map<string, AbortController>();
    const pending = new Map<string, Staged>();
    const info = 'id,title,created,status,sample,lastSeq';
    const one = (id: string) => db.prepare('SELECT ' + info + ' FROM runs WHERE id=?').get(id);
    const history = (id: string, cursor = 0) => db.prepare('SELECT payload FROM frames WHERE runId=? AND seq>? ORDER BY seq').all(id, cursor).map(x => JSON.parse(String(x.payload)) as Frame);
    function snapshot(id: string): Snapshot {
        const v = db.prepare('SELECT ' + info + ',files,result FROM runs WHERE id=?').get(id);
        if (!v)
            throw Error('记录不存在');
        return { ...v, sample: !!v.sample, files: JSON.parse(String(v.files)), result: v.result ? JSON.parse(String(v.result)) : null, events: history(id) } as unknown as Snapshot;
    }
    function tx(action: () => void) {
        db.exec('BEGIN IMMEDIATE');
        try {
            action();
            db.exec('COMMIT');
        }
        catch (e) {
            db.exec('ROLLBACK');
            throw e;
        }
    }
    function frame(e: Frame) { return 'id: ' + e.seq + '\ndata: ' + JSON.stringify(e) + '\n\n'; }
    function append(id: string, type: Frame['type'], message: string, tool?: string, result?: Result) {
        const row = one(id);
        if (!row || row.status !== 'running')
            return;
        const status: Status = type === 'start' || type === 'tool' ? 'running' : type;
        const event: Frame = { runId: id, seq: Number(row.lastSeq) + 1, type, message, tool };
        tx(() => {
            db.prepare('INSERT INTO frames VALUES(?,?,?)').run(id, event.seq, JSON.stringify(event));
            db.prepare('UPDATE runs SET lastSeq=?,status=?,result=? WHERE id=?').run(event.seq, status, result ? JSON.stringify(result) : null, id);
        });
        for (const client of listeners.get(id) ?? []) {
            client.write(frame(event));
            if (status !== 'running')
                client.end();
        }
        if (status !== 'running') {
            listeners.delete(id);
            controllers.delete(id);
        }
    }
    for (const row of db.prepare("SELECT id FROM runs WHERE status='running'").all()) {
        append(String(row.id), 'interrupted', '后台进程中断，原始快照已保留，可重试');
    }
    function finishError(id: string, e: unknown) {
        try {
            append(id, 'failed', e instanceof Error && e.message.startsWith('本次') ? e.message : '分析或保存失败，请检查存储空间并重试');
        }
        catch {
            for (const c of listeners.get(id) ?? [])
                c.destroy();
            throw Error('数据库无法写入');
        }
    }
    async function execute(id: string, docs: Doc[], signal: AbortSignal) {
        try {
            const r = await analyze(docs, signal, async (name, message) => {
                signal.throwIfAborted();
                append(id, 'tool', message, name);
                await delay(pace, undefined, { signal });
            });
            signal.throwIfAborted();
            append(id, 'done', '报告已生成', undefined, r);
        }
        catch (e) {
            if (!signal.aborted)
                finishError(id, e);
        }
    }
    function start(b: Input) {
        if (typeof b.key !== 'string' || !re.test(b.key))
            throw Error('请求编号无效');
        const origin = b.retry || b.ticket;
        if (typeof origin !== 'string' || !re.test(origin))
            throw Error('没有可用资料');
        const old = db.prepare('SELECT id,origin FROM runs WHERE request=?').get(b.key);
        if (old) {
            if (old.origin !== origin)
                throw Error('请求编号已绑定其他输入');
            return old.id;
        }
        let data = pending.get(b.ticket);
        if (b.retry) {
            const prior = snapshot(b.retry);
            if (prior.status === 'running')
                throw Error('请等待任务结束');
            data = { docs: prior.files, sample: prior.sample };
        }
        if (!data?.docs.length)
            throw Error('资料已失效，请重新选择');
        const { docs, sample } = data;
        const title = sample ? '会议室 · 字幕中断复盘' : (docs.find(f => f.kind === 'log') ?? docs[0]).name;
        const id = randomUUID();
        db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?,?,?,?,NULL)').run(id, b.key, origin, Date.now(), title, Number(sample), 'running', 0, JSON.stringify(docs));
        if (!b.retry)
            pending.delete(b.ticket);
        append(id, 'start', '开始分析');
        const ctrl = new AbortController();
        controllers.set(id, ctrl);
        void execute(id, docs, ctrl.signal);
        return id;
    }
    const chat=conversations(db,snapshot);
    const server = http.createServer(async (req, res) => {
        const send = (code: number, data: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
        if (req.headers.authorization !== 'Bearer ' + token || req.headers.origin)
            return send(403, { error: '拒绝访问' });
        const path = req.url, method = req.method;
        try {
            let content = '';
            req.setEncoding('utf8');
            for await (const chunk of req) {
                content += chunk;
                if (content.length > 32768)
                    return send(413, { error: '请求过大' });
            }
            const b = JSON.parse(content || '{}') as Input;
            if (path === '/api/tasks' && method === 'GET')
                return send(200, db.prepare('SELECT ' + info + ' FROM runs ORDER BY created DESC,rowid DESC').all().map(r => ({ ...r, sample: !!r.sample })));
            if (path === '/api/stage' && method === 'POST') {
                const prev = b.ticket ? pending.get(b.ticket) : null;
                if (b.ticket && !prev)
                    throw Error('导入已过期');
                const docs = (prev?.docs ?? []).slice();
                if (b.index !== undefined) {
                    if (!Number.isInteger(b.index) || !docs[b.index])
                        throw Error('未找到资料');
                    docs.splice(b.index, 1);
                }
                else {
                    const added = await openDocuments(b.paths);
                    for (const doc of added)
                        if (!docs.some(d => d.version === doc.version && d.name === doc.name))
                            docs.push(doc);
                }
                if (docs.length > 10 || docs.reduce((n, d) => n + d.size, 0) > 8388608)
                    throw Error('每次最多 10 份资料，合计 8 MB');
                const ticket = randomUUID();
                pending.clear();
                const sample = !!b.sample && !b.ticket;
                pending.set(ticket, { docs, sample });
                return send(200, { ticket, sample, files: docs.map(({ text, ...meta }) => meta) });
            }
            if (path === '/api/stage' && method === 'DELETE') {
                pending.delete(b.ticket);
                return send(200, true);
            }
            if (path === '/api/tasks' && method === 'POST')
                return send(201, { id: start(b) });
            if(path==='/api/health' && method==='GET') return send(200,db.prepare('PRAGMA quick_check(1)').get()?.quick_check==='ok');
            if(path==='/api/busy' && method==='GET') return send(200,controllers.size>0||chat.anyBusy());
            if(path==='/api/model' && method==='GET') return send(200,await availability());
            const m = /^\/api\/tasks\/([0-9a-f-]+)(?:\/(events|cancel|report|chat|chat-stop))?$/.exec(path ?? '');
            const id = m?.[1] ?? '', action = m?.[2], v = one(id);
            if (!v)
                return send(404, { error: '未找到任务' });
            if(action==='chat' && ['GET','POST','DELETE'].includes(method!)){
                if(method==='POST') chat.ask(id,b.key,b.question);
                if(method==='DELETE') chat.clear(id);
                return send(200,chat.list(id));
            }
            if(action==='chat-stop' && method==='POST'){
                chat.stop(id,b.key);
                return send(200,chat.list(id));
            }
            if (!action && method === 'GET')
                return send(200, snapshot(id));
            if (!action && method === 'DELETE') {
                if(chat.busy(id)) return send(409,{error:'请先停止 Agent 追问'});
                if (v.status === 'running')
                    return send(409, { error: '请先停止任务' });
                db.prepare('DELETE FROM runs WHERE id=?').run(id);
                return send(200, true);
            }
            if (action === 'report' && method === 'GET')
                return send(200, markdown(snapshot(id)));
            if (action === 'cancel' && method === 'POST') {
                if (v.status === 'running') {
                    controllers.get(id)?.abort();
                    append(id, 'cancelled', '用户已停止');
                }
                return send(200, snapshot(id));
            }
            if (action === 'events' && method === 'GET') {
                const raw = req.headers['last-event-id'] ?? '0', cursor = Number(raw);
                if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(cursor) || cursor > Number(v.lastSeq))
                    return send(400, { error: '游标无效' });
                if (v.status !== 'running' && cursor === v.lastSeq) {
                    res.writeHead(204);
                    return res.end();
                }
                res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
                res.write('retry: 300\n\n');
                for (const e of history(id, cursor))
                    res.write(frame(e));
                if (v.status !== 'running')
                    return res.end();
                const set = listeners.get(id) ?? new Set<http.ServerResponse>();
                listeners.set(id, set);
                set.add(res);
                res.once('close', () => { set.delete(res); if (!set.size)
                    listeners.delete(id); });
                return;
            }
            send(405, { error: '方法不支持' });
        }
        catch (e) {
            const message = (e as Error).message;
            send(400, { error: /^[\u4e00-\u9fa5]/.test(message) && !message.includes('\\') ? message : '读取或保存失败，请检查本地文件与磁盘空间' });
        }
    });
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    return { url: 'http://127.0.0.1:' + (server.address() as {
            port: number;
        }).port, close: async () => {
            for (const c of controllers.values())
                c.abort();
            await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
            chat.close();
            db.close();
        } };
}
