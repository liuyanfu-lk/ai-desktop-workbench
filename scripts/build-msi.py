"""Windows x64, CPython 3.12 x64. Build only from the packaged runtime allowlist."""
from pathlib import Path
import hashlib,json,sys,uuid,os,tempfile,shutil
import msilib as m, msilib.schema as schema, msilib.sequence as seq
assert m.AMD64
base=Path(__file__).resolve().parents[1]
os.chdir(base)
version=json.loads(Path('package.json').read_text())['version']
name='TraceDesk-'+version+'-x64'
target=Path('release')/(name+'.msi')
target.parent.mkdir(exist_ok=True)
if target.exists(): raise SystemExit('Choose a new version or archive existing release first')
runtime=Path('node_modules/electron/dist')
allowed=json.loads(Path('scripts/runtime-files.json').read_text())
def sha(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
files={}
for k,v in allowed.items():
 p=runtime/('electron.exe' if k=='TraceDesk.exe' else k)
 if sha(p)!=v:raise ValueError('runtime mismatch '+k)
 if k=='TraceDesk.exe':
  target_exe=Path(tempfile.mkdtemp(prefix='trace-runtime-'))/k
  shutil.copyfile(p,target_exe)
  p=target_exe
 files[k]=p
for folder in ('dist','dist-electron','samples'):
 for p in Path(folder).rglob('*'):
  if p.is_file() and (folder!='dist-electron' or (p.stem+'.ts' in {f.name for f in Path('electron').glob('*.ts')} and p.suffix=='.js')) and p.name not in ('mock-server.js','capture.js') and (folder!='samples' or p.name in ('meeting.txt','guide.md','events.jsonl','mixed.jsonl','unknown.jsonl')):
   files['resources/app/'+p.as_posix()]=p
tmp=Path(tempfile.mkdtemp(prefix='trace-msi-'))
pkg=tmp/'package.json'
pkg.write_text(json.dumps(dict(name='trace-workbench-vnext',version=version,main='dist-electron/main.js',productName='TraceDesk')))
files['resources/app/package.json']=pkg
assert 'resources/app/dist/index.html' in files and 'resources/app/dist-electron/main.js' in files
def guid(label):return '{'+str(uuid.uuid5(uuid.NAMESPACE_URL,'liuyanfu/tracedesk/'+label)).upper()+'}'
product=guid('product/'+version)
db=m.init_database(str(tmp/'app.msi'),schema,'TraceDesk Workbench',product,version,'TraceDesk')
si=db.GetSummaryInformation(20)
si.SetProperty(m.PID_WORDCOUNT,10)
si.Persist()
def rows(t,r):m.add_data(db,t,r)
rows('Property',[('UpgradeCode',guid('upgrade')),('ARPNOMODIFY','1'),('INSTALLLEVEL','1'),('DefaultUIFont','DlgFont8')])
rows('TextStyle',[('DlgFont8','Segoe UI',9,None,0)])
rows('InstallExecuteSequence',seq.InstallExecuteSequence)
rows('InstallUISequence',[x for x in seq.InstallUISequence if x[2]>0])
cab=m.CAB('payload.cab')
feat=m.Feature(db,'Workbench','TraceDesk','Local meeting review',1)
root=m.Directory(db,cab,None,str(base),'TARGETDIR','SourceDir')
local=m.Directory(db,cab,root,'','LocalAppDataFolder','.')
menu=m.Directory(db,cab,root,'','ProgramMenuFolder','.')
app=m.Directory(db,cab,local,'','INSTALLDIR','TDESK06|TraceDesk Workbench')
dirs={'.':app}
for i,(k,p) in enumerate(sorted(files.items())):
 parent=Path(k).parent
 for sub in [*reversed(parent.parents),parent]:
  if str(sub) not in dirs:
   d=dirs[str(sub.parent)]
   dirs[str(sub)]=m.Directory(db,cab,d,'','D'+str(len(dirs)),d.make_short(sub.name)+'|'+sub.name)
 d=dirs[str(parent)]
 comp='Part'+str(i)
 d.start_component(comp,feat,0,keyfile=p.name,uuid=guid('file/'+k))
 key=d.add_file(p.name,str(p.absolute()))
 if k=='TraceDesk.exe':
  rows('Shortcut',[('Launch','ProgramMenuFolder','TDESK|TraceDesk Workbench',comp,'[#'+key+']',None,'TraceDesk Workbench',None,None,None,1,'INSTALLDIR')])
cab.commit(db)
del si,db
shutil.copyfile(tmp/'app.msi',target)
target.with_suffix('.json').write_text(json.dumps(dict(product=product,version=version,files={k:sha(v) for k,v in files.items()}),indent=2))
target.with_suffix('.sha256').write_text(sha(target)+'  '+target.name+'\n')
print(product,target,target.stat().st_size,len(files),sha(target))
