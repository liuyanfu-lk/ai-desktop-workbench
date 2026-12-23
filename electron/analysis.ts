import { createHash } from 'node:crypto';
import { stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { setImmediate as yieldLoop } from 'node:timers/promises';
import type { Doc, Point, Finding, Ref, Result, Snapshot } from './shared';
const MAX = 2 * 1024 * 1024;
export const lines = (s: string) => s.split(/\r\n|\n|\r/);
export function parsePoint(s: string, file: number, line: number): Point {
    const { ts, event, device } = JSON.parse(s);
    if (typeof ts !== 'string' || !/^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(ts) ||
        Number(ts.slice(11, 13)) > 23 || !Number.isFinite(Date.parse(ts)) ||
        new Date(ts.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== ts.slice(0, 10))
        throw Error('缺少有效时间或时区');
    if (typeof device !== 'string' || !device.trim() || device.length > 64 || typeof event !== 'string' || !event.trim() || event.length > 80)
        throw Error('设备或事件缺失');
    return { device, event, utc: Date.parse(ts), file, line };
}
export async function openDocuments(paths: string[]): Promise<Doc[]> {
    if (!paths.length || paths.length > 10)
        throw Error('每次请选择 1–10 份资料');
    let total = 0;
    const docs: Doc[] = [];
    for (const p of paths) {
        if (!path.isAbsolute(p) || /^[\\/]{2}/.test(p) || p.includes('\0'))
            throw Error('仅支持本地文件');
        const name = path.basename(p), ext = path.extname(name).toLowerCase();
        if (!['.md', '.txt', '.jsonl'].includes(ext))
            throw Error('仅支持 TXT、MD 和 JSONL');
        const meta = await stat(p);
        if (!meta.isFile() || !meta.size || meta.size > MAX || total + meta.size > 4 * MAX)
            throw Error('空文件或超过限制（单份 2 MB，合计 8 MB）');
        const bytes = await readFile(p);
        total += bytes.length;
        if (total > 4 * MAX || !bytes.length || bytes.length > MAX)
            throw Error('文件大小发生变化');
        let text = '';
        try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        }
        catch {
            throw Error(name + ' 需要 UTF-8 编码');
        }
        if (!text.trim() || text.includes('\0'))
            throw Error(name + ' 不是有效文本');
        const rows = lines(text), issues: string[] = [];
        if (rows.at(-1) === '')
            rows.pop();
        if (rows.length > 40000)
            throw Error('每份最多 40000 行');
        const kind = ext === '.md' ? 'manual' : ext === '.txt' ? 'transcript' : 'log';
        if (kind === 'log')
            for (let i = 0; i < rows.length; i++) {
                if (!rows[i].trim())
                    continue;
                try {
                    parsePoint(rows[i], docs.length, i + 1);
                }
                catch {
                    issues.push('L' + (i + 1));
                }
                if (i % 500 === 0)
                    await yieldLoop();
            }
        const version = createHash('sha256').update(bytes).digest('hex');
        if (!docs.some(d => d.version === version && d.name === name))
            docs.push({ name, version, kind, text, lines: rows.length, issues, size: bytes.length });
    }
    return docs;
}
export const stamp = (n: number) => new Date(n + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
export const seconds = (a: number, b: number) => String((b - a) / 1000);
export async function analyze(files: Doc[], signal: AbortSignal, step: (name: string, message: string) => Promise<void>): Promise<Result> {
    const bins = new Map<string, Point[]>(), seen = new Set<string>();
    const notes: Ref[] = [], manual: Ref[] = [];
    let duplicates = 0;
    await step('list_sources', '已核对 ' + files.length + ' 份资料版本');
    for (const [i, f] of files.entries()) {
        const rows = lines(f.text);
        for (const [j, s] of rows.entries()) {
            if (j % 256 === 0) {
                await yieldLoop();
                signal.throwIfAborted();
            }
            if (!s.trim())
                continue;
            if (f.kind !== 'log') {
                const dest = f.kind === 'manual' ? manual : notes;
                if (dest.length < 24 && /字幕|录音|断开|恢复|重连|中断|音频|caption|recording/i.test(s) && !s.startsWith('#'))
                    dest.push({ file: i, line: j + 1 });
                continue;
            }
            let p: Point;
            try {
                p = parsePoint(s, i, j + 1);
            }
            catch {
                continue;
            }
            const key = JSON.stringify([p.device, p.utc, p.event]);
            if (seen.has(key)) {
                duplicates++;
                continue;
            }
            seen.add(key);
            if (!bins.has(p.device))
                bins.set(p.device, []);
            bins.get(p.device)!.push(p);
            if (seen.size > 30000 || bins.size > 200)
                throw Error('本次超过 30000 个事件或 200 台设备，请分批处理');
        }
    }
    const devices: Finding[] = [];
    for (const [device, points] of bins) {
        points.sort((a, b) => a.utc - b.utc || a.file - b.file || a.line - b.line);
        const gaps: Finding['gaps'] = [];
        let open: Finding['gaps'][number] | undefined, unpaired = 0;
        for (const p of points) {
            if (open && (p.event === 'session.end' || p.event === 'session.start')) {
                open.boundary = p.utc;
                open = undefined;
            }
            if (p.event === 'caption.down' && !open) {
                open = { start: p, writes: [] };
                gaps.push(open);
            }
            if (p.event === 'caption.up') {
                if (open) {
                    open.end = p;
                    open.writes = open.writes.filter(w => w.utc < p.utc);
                    open = undefined;
                }
                else
                    unpaired++;
            }
            if (open && p.event === 'recording.write' && p.utc > open.start.utc)
                open.writes.push(p);
        }
        devices.push({ device, points, gaps, unpaired });
    }
    await step('query_device_events', '已排序 ' + seen.size + ' 个事件，去除 ' + duplicates + ' 条重复记录');
    await step('search_transcript', '转写线索 ' + notes.length + ' 条');
    await step('lookup_manual', '手册线索 ' + manual.length + ' 条');
    const gaps = devices.flatMap(d => d.gaps);
    const missing = gaps.filter(g => !g.end).length;
    const summary = !devices.length ? '没有可用的设备事件，无法判定字幕中断。' : !gaps.length ?
        '未找到字幕断开事件，不代表连接始终正常。' : '检测到 ' + gaps.length + ' 次字幕中断' + (missing ? '，其中 ' + missing + ' 次恢复时间未知。' : '，均有对应恢复事件。');
    await step('draft_report', summary);
    return { devices, duplicates, notes, manual, summary };
}
const plain = (s: string) => s.replace(/[\\\x60*_\[\]<>()!|#]/g, '\\$&').replace(/[\r\n]+/g, ' ');
export function markdown(s: Snapshot) {
    const r = s.result;
    if (!r || s.status !== 'done')
        throw Error('任务尚未完成');
    const loc = (p: Ref) => '[F' + (p.file + 1) + ' · L' + p.line + ']';
    const out = ['# ' + plain(s.title), '', s.sample ? '合成样例 · 本地规则分析' : '本地规则分析', '时间统一为 UTC+08:00。', '', r.summary, '', '## 事件与依据', ''];
    for (const d of r.devices) {
        out.push('### ' + plain(d.device), '');
        if (!d.gaps.length)
            out.push('没有检测到断开事件。');
        for (const g of d.gaps) {
            out.push('- ' + stamp(g.start.utc) + ' ' + loc(g.start) + ' → ' + (g.end ? stamp(g.end.utc) + ' ' + loc(g.end) + '，中断 ' + seconds(g.start.utc, g.end.utc) + ' 秒' : '恢复时间未知'));
            out.push('  - ' + (g.writes.length ? '观察到 ' + g.writes.length + ' 次录音写入，首条 ' + stamp(g.writes[0].utc) + ' ' + loc(g.writes[0]) : '没有相应录音写入证据。'));
        }
        if (d.unpaired)
            out.push('未配对恢复事件 ' + d.unpaired + ' 条。');
        out.push('');
    }
    out.push('## 核对建议', '', '单点写入不能证明录音全程完整。没有写入记录也不能判定停录。请回听相关片段，并核对设备和服务端时钟。现有证据不能确定中断根因。', '', '## 转写及手册线索（关键词匹配）', '');
    const texts = s.files.map(f => lines(f.text));
    for (const p of [...r.notes, ...r.manual])
        out.push('- ' + loc(p) + ' ' + plain(texts[p.file][p.line - 1].slice(0, 320)));
    out.push('', '## 资料版本', '', '已去重 ' + r.duplicates + ' 条。每条引用均指向本次快照。', '');
    for (const [i, f] of s.files.entries())
        out.push('- F' + (i + 1) + ' ' + plain(f.name) + ' · SHA-256 ' + f.version + (f.issues.length ? ' · 忽略无效行 ' + f.issues.length + '（' + f.issues.slice(0, 20).join(', ') + '）' : ''));
    return out.join('\n') + '\n';
}
