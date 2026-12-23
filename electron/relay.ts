import type { Frame, Signal } from './shared';
import { setTimeout as delay } from 'node:timers/promises';
export async function subscribe(url: string, token: string, id: string, seq: number, signal: AbortSignal, post: (event: Signal) => void) {
    let errors = 0;
    while (!signal.aborted) {
        try {
            const res = await fetch(url + '/api/tasks/' + id + '/events', {
                headers: { Authorization: 'Bearer ' + token, 'Last-Event-ID': String(seq) }, signal, redirect: 'error'
            });
            if ([204, 400, 404].includes(res.status)) {
                post({ type: 'refresh', runId: id, message: '获取任务快照' });
                return;
            }
            if (!res.ok || !res.body)
                throw Error('stream');
            const decoder = new TextDecoder();
            let buf = '';
            for await (const chunk of res.body as any) {
                if (signal.aborted)
                    return;
                buf += decoder.decode(chunk, { stream: true });
                while (buf.includes('\n\n')) {
                    const n = buf.indexOf('\n\n'), part = buf.slice(0, n);
                    buf = buf.slice(n + 2);
                    const str = part.split('\n').find(x => x.startsWith('data: '));
                    if (!str)
                        continue;
                    const e = JSON.parse(str.slice(6)) as Frame;
                    if (e.runId !== id || !Number.isSafeInteger(e.seq) || e.seq > seq + 1)
                        throw Error('gap');
                    if (e.seq <= seq)
                        continue;
                    post(e);
                    seq = e.seq;
                    errors = 0;
                    if (e.type !== 'start' && e.type !== 'tool')
                        return;
                }
            }
        }
        catch {
            if (signal.aborted)
                return;
        }
        if (++errors > 5) {
            post({ type: 'refresh', runId: id, message: '连接中断，核对状态' });
            return;
        }
        post({ type: 'reconnecting', runId: id, message: '重新连接 · 已接收 ' + seq + ' 条事件' });
        await delay(160 * errors, undefined, { signal }).catch(() => { });
    }
}
