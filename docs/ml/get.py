import json,sys,subprocess,os
from remotezip import RemoteZip
sel=json.load(open('sample.json'))[int(sys.argv[1])::4]
z=RemoteZip('https://os.unil.cloud.switch.ch/fma/fma_large.zip')
names=set(z.namelist()); print(len(names),list(names)[:2],flush=True)
ok=0
for s in sel:
    tid=s['id']; n='fma_large/%03d/%06d.mp3'%(tid//1000,tid)
    if n not in names: continue
    if os.path.exists('pcm/%d.f32'%tid): ok+=1; continue
    p='audio/%d.mp3'%tid
    try:
        open(p,'wb').write(z.read(n))
        subprocess.run(['ffmpeg','-v','error','-y','-i',p,'-ac','1','-ar','44100','-f','f32le','pcm/%d.f32'%tid],check=True)
        os.remove(p); ok+=1
    except Exception as e: print('fail',tid,e,flush=True)
print('done',ok,flush=True)
