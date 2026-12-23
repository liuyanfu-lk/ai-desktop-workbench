export type Kind = 'log' | 'transcript' | 'manual';
export type FileInfo = {
    name: string;
    kind: Kind;
    version: string;
    size: number;
    lines: number;
    issues: string[];
};
export type Doc = FileInfo & {
    text: string;
};
export type Ref = {
    file: number;
    line: number;
};
export type Point = Ref & {
    device: string;
    utc: number;
    event: string;
};
export type Gap = {
    start: Point;
    end?: Point;
    boundary?: number;
    writes: Point[];
};
export type Finding = {
    device: string;
    gaps: Gap[];
    points: Point[];
    unpaired: number;
};
export type Result = {
    devices: Finding[];
    duplicates: number;
    notes: Ref[];
    manual: Ref[];
    summary: string;
};
export type Status = 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted';
export type Info = {
    id: string;
    title: string;
    created: number;
    status: Status;
    sample: boolean;
    lastSeq: number;
};
export type Frame = {
    runId: string;
    seq: number;
    type: 'start' | 'tool' | 'done' | 'failed' | 'cancelled' | 'interrupted';
    message: string;
    tool?: string;
};
export type Snapshot = Info & {
    files: Doc[];
    result: Result | null;
    events: Frame[];
};
export type Draft = {
    files: FileInfo[];
    sample: boolean;
    ticket: string;
};
export type Signal = Frame | {type:'pane';runId?:string;open:boolean;focus:Ref;message:string} | {
    type: 'offline' | 'ready' | 'reconnecting' | 'refresh';
    runId?: string;
    message: string;
};
export type Step = {id:string; name:string; args:string; ms:number; result:string; refs:string[]};
export type Turn = {key:string; question:string; created:number; model:string; status:Status; phase:string; steps:Step[]; answer:string};
export type Health={version:string;electron:string;node:string;arch:string;db:boolean;space:number;writable:boolean;events:string[];retries:number;uptime:number};
export interface Desktop {
    health():Promise<Health>;
    saveHealth():Promise<boolean>;
    recover():Promise<void>;
    detach(id:string,p:Ref):Promise<boolean>;
    position(id:string,p:Ref):Promise<boolean>;
    dock():Promise<void>;
    model(): Promise<{model:string; ready:boolean; detail:string}>;
    chat(id:string):Promise<Turn[]>;
    ask(id:string,key:string,question:string):Promise<Turn[]>;
    stopChat(id:string,key:string):Promise<Turn[]>;
    clearChat(id:string):Promise<Turn[]>;
    history(): Promise<Info[]>;
    inspect(id: string): Promise<Snapshot>;
    prepare(mode: 'sample' | 'pick', ticket?: string): Promise<Draft | null>;
    drop(files: File[], ticket?: string): Promise<Draft>;
    remove(ticket: string, index: number): Promise<Draft>;
    forget(ticket: string): Promise<void>;
    run(ticket: string, key: string): Promise<string>;
    retry(id: string, key: string): Promise<string>;
    cancel(id: string): Promise<Snapshot>;
    discard(id: string): Promise<void>;
    report(id: string): Promise<string>;
    save(id: string): Promise<string | null>;
    watch(id: string, seq: number): Promise<void>;
    listen(fn: (event: Signal) => void): () => void;
}
