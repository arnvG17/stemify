"""Compare saved reference estimates and a windowed Spleeter blend. See PHONE_SERVER.md."""
import numpy as np,onnxruntime as ort,time,sys,subprocess
from pathlib import Path
root,folder,kim,ffmpeg=map(Path,sys.argv[1:])
opt=ort.SessionOptions();opt.intra_op_num_threads=1;opt.enable_cpu_mem_arena=False;opt.enable_mem_pattern=False;opt.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
def net(stem):
 a=bytearray((root/f'models/spleeter-{stem}.onnx').read_bytes());assert a[39318080]==4;a[39318080]=1
 return ort.InferenceSession(bytes(a),opt,providers=['CPUExecutionProvider'])
nets=list(map(net,['vocals','accompaniment']))
def spec(a):
 return np.fft.rfft(np.lib.stride_tricks.sliding_window_view(a,2048,axis=0)[::512]*win)
def render(a):
 out=np.zeros((127*512+2048,2)); d=np.zeros(len(out))
 for i,x in enumerate(np.fft.irfft(a)*win):
  out[i*512:i*512+2048]+=x.T;d[i*512:i*512+2048]+=win*win
 return (out/d.clip(1e-7)[:,None])[17*512:17*512+core]
win=np.hanning(2049)[:-1];core=96*512;over=8*512
def predict(mix):
 results={}
 for start in range(0,len(mix),core-over):
  y=np.arange(start-17*512,start+114*512);n=len(mix);q=y%(2*n-2)
  f=spec(mix[np.minimum(q,2*n-2-q)])
  x=2*np.abs(f[:,:,:1024]).astype('f').transpose(1,0,2)[:,None]
  v,b=[s.run(None,{'x':x})[0][:,0].transpose(1,0,2) for s in nets]
  def calc(m):
   return render(f*np.pad(m,((0,0),(0,0),(0,1)),mode='edge'))
  for k,mask in [('dual',v*v/(v*v+b*b+1e-10)),('soft',v/(v+b+1e-10)),('single',np.clip(v/(np.abs(f[:,:,:1024])*2+1e-8),0,1))]:
   out=results.setdefault(k,np.zeros_like(mix));end=min(n,start+core);t=calc(mask)[:end-start]
   if start:
    w=(1+np.arange(over))[:,None]/(over+1)
    t[:over]=t[:over]*w+out[start:start+over]*(1-w)
   out[start:end]=t
  if end==n:break
 return results
def score(v,b,e):
 vs,bs,es=[spec(x) for x in (v,b,e)]
 def leak(x,t,est):
  gate=(np.abs(x)>4*np.abs(t))
  return 10*np.log10(np.sum(np.abs(est[gate])**2)/np.sum(np.abs(x[gate])**2))
 return [10*np.log10(np.sum(v*v)/np.sum((v-e)**2)),leak(bs,vs,es),leak(vs,bs,vs+bs-es)]
results={}
for file in sorted(folder.glob('*.npz')):
 z=np.load(file);v=z['vocal'];b=z['backing'];idx=file.stem
 t=time.time();est=predict(v+b)
 for variant in ['umx','umx-wiener','umx-wiener2']:
  est[variant]=np.load(folder/f'{idx}-{variant}.npy')
 raw=subprocess.check_output([str(ffmpeg),'-v','error','-i',str(kim/f'clean/{idx}.stem-mix-desktop-vocals.wav'),'-ar','22050','-f','f32le','pipe:1'])
 est['kim']=np.frombuffer(raw,'<f4').reshape(-1,2)
 est['blend']=(est['dual']+est['umx-wiener'])*.5
 for k,y in est.items():
  results.setdefault(k,[]).append(score(v,b,y))
 print(idx,round(time.time()-t,2),flush=True)
for k,rows in results.items():
 diff=np.array(rows)-results['umx']
 print(k,'sdr/music leakage/vocal leakage',np.median(rows,axis=0).round(2), 'median changes',np.median(diff,axis=0).round(2),'improvements',np.sum(diff*[1,-1,-1]>0,axis=0))
