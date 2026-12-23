import { service } from './service';
process.parentPort.once('message', async ({ data }) => {
    try {
        const runtime = await service(data.file, data.token);
        process.parentPort.once('message', () => { void runtime.close().then(() => process.exit(0)); });
        process.parentPort.postMessage(runtime.url);
    }
    catch {
        process.exit(2);
    }
});
