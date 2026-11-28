import json,numpy as np,glob
def mel_fb(sr,n_fft,n=24,fmin=30,fmax=16000):
    m=lambda f:2595*np.log10(1+f/700);im=lambda m_:700*(10**(m_/2595)-1)
    pts=im(np.linspace(m(fmin),m(fmax),n+2));bins=np.floor((n_fft+1)*pts/sr).astype(int)
    fb=np.zeros((n,n_fft//2+1))
    for i in range(n):
        a,b,c=bins[i],bins[i+1],bins[i+2]
        if b>a: fb[i,a:b]=(np.arange(a,b)-a)/(b-a)
        if c>b: fb[i,b:c]=(c-np.arange(b,c))/(c-b)
    return fb
sr=44100;N=2048;H=1024;fb=mel_fb(sr,N);win=np.hanning(N)
out={}
for p in glob.glob('pcm/*.f32'):
    x=np.fromfile(p,dtype=np.float32)
    if len(x)<sr*20: continue
    x=x[len(x)//2-sr*12:len(x)//2+sr*12] if len(x)>sr*24 else x
    fr=np.lib.stride_tricks.sliding_window_view(x,N)[::H]*win
    S=np.abs(np.fft.rfft(fr,axis=1))**2
    M=np.log10(S@fb.T+1e-10)
    freqs=np.fft.rfftfreq(N,1/sr);tot=S.sum(1)+1e-12
    cen=(S*freqs).sum(1)/tot;cs=np.cumsum(S,1);roll=freqs[(cs>=0.85*tot[:,None]).argmax(1)]
    flat=np.exp(np.log(S+1e-12).mean(1))/(S.mean(1)+1e-12)
    flux=np.maximum(0,np.diff(M,axis=0)).sum(1)
    ac=np.correlate(flux-flux.mean(),flux-flux.mean(),'full')[len(flux)-1:];ac/=ac[0]+1e-12
    lags=ac[8:80:4]  # rhythm periodicity shape (about 0.2-1.9 s)
    f=list(M.mean(0))+list(M.std(0))+[cen.mean()/1000,cen.std()/1000,roll.mean()/1000,flat.mean(),flux.mean(),flux.std()]+list(lags)
    out[int(p.split('/')[1].split('.')[0])]=[float(v) for v in f]
json.dump(out,open('rich.json','w'));print(len(out))
