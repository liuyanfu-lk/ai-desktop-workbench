import {app} from 'electron';
import {appendFileSync,readFileSync,statSync,renameSync,existsSync} from 'node:fs';
import {statfs} from 'node:fs/promises';
import path from 'node:path';
import type {Health} from './shared';

const codes=['boot','online','worker_exit','worker_limit','manual_retry','renderer_exit','load_failed','write_failed','fatal','quit'] as const;
export function recorder(dir:string){
    const file=path.join(dir,'health.log');
    let writable=true;
    function mark(code:typeof codes[number]){
        try{
            if(existsSync(file)&&statSync(file).size>=65536)renameSync(file,file+'.1');
            appendFileSync(file,new Date().toISOString()+' '+code+'\n');
            writable=true;
        }catch{writable=false}
    }
    async function report(retries:number,check:()=>Promise<unknown>):Promise<Health>{
        let events:string[]=[],space=-1,db=false;
        try{
            const disk=await statfs(dir);
            space=Math.floor(disk.bavail*disk.bsize/1048576);
            if(statSync(file).size<=66000)events=readFileSync(file,'utf8').trim().split('\n').filter(x=>{
                const [time,code,...tail]=x.split(' ');
                return !tail.length&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(time)&&codes.some(c=>c===code);
            }).slice(-12).reverse();
        }catch{writable=false}
        try{db=(await check())===true}catch{}
        return {version:app.getVersion(),electron:process.versions.electron,node:process.versions.node,arch:process.arch,
            db,space,writable,events,retries,uptime:Math.floor(process.uptime())};
    }
    return {mark,report};
}