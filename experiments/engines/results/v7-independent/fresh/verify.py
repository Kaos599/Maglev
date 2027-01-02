"""Independent checks on the unmodified release example. No external routes."""
import hashlib,json,os,re,shutil,socket,subprocess,sys,tempfile,threading,time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
def outcome(case,code,data,n):
    """Require exact whole revisions or explicit rejection before publication."""
    if case=='full':return code==1 and data is None
    if case in ('rotate','changed','mixedtag') and code==1 and data is None:return True
    return code==0 and (data==b'A'*n or (case!='stable' and data==b'B'*n))
def isolate():
    """Check the actual network namespace, including kernel fallback interfaces."""
    flags={n:int(Path('/sys/class/net',n,'flags').read_text(),16) for _,n in socket.if_nameindex()}
    assert {n for n,v in flags.items() if v&1}=={'lo'},flags
    assert not Path('/proc/net/route').read_text().splitlines()[1:]
    assert len(os.sched_getaffinity(0))==1
    return dict(flags=flags,cpu=list(os.sched_getaffinity(0)),quota=Path('/sys/fs/cgroup/cpu.max').read_text().strip())
def gaps(events):
    """Count the first follow-up after each refusal, separately from same-offset retries."""
    return [round(min((x['t']-v['sent'] for x in events if x.get('body') and x['t']>v['sent']),default=9999),6) for v in events if 'wait' in v]
def trial(binary,case,parts):
    """Keep a timeline of actual range requests, replies and published bytes."""
    n=12*1048576
    events=[]; lock=threading.Lock(); t0=time.monotonic()
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*a):pass
        def do_GET(self):
            m=re.fullmatch(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''))
            a,b=(int(m[1]),int(m[2] or n-1)) if m else (0,n-1)
            with lock:
                event=dict(t=time.monotonic()-t0,path=self.path,a=a,b=b,cond=self.headers.get('If-Range'))
                first=not any(v.get('body') for v in events)
                events.append(event)
                if self.path=='/start':
                    target='B' if case in ('rotate','changed') and a>=n//2 else 'A'
                    event.update(location=target)
                    self.send_response(302);self.send_header('Location','/'+target+'/payload.bin')
                    self.send_header('Content-Length','0');self.end_headers();return
                body=b-a>1023
                event.update(body=body)
                ordinal=sum(1 for v in events if v.get('body'))
                width=parts or 4
                if case=='stale' and body and width < ordinal <= 2*width:
                    wait=8 if ordinal==width+1 else 1
                    status=429 if wait==8 else 503
                    self.send_response(status);self.send_header('Content-Length','0')
                    self.send_header('Retry-After',str(wait));event.update(refusal=status,sent=time.monotonic()-t0,wait=wait)
                    self.end_headers();return
                if case=='fallback' and body and m and a==0 and not any('refusal' in v for v in events):
                    self.send_response(502);self.send_header('Content-Length','0')
                    self.send_header('Retry-After','8');event.update(refusal=502,sent=time.monotonic()-t0,wait=8)
                    self.end_headers();return
                if first and body and case=='full':
                    free=shutil.disk_usage(folder).free
                    assert free<=256*1048576
                    with open(Path(folder)/'ballast','wb') as f:
                        os.posix_fallocate(f.fileno(),0,max(0,free-3*1048576))
                    event.update(free=shutil.disk_usage(folder).free)
                if first and body and case.isdigit():
                    self.send_response(int(case)); self.send_header('Content-Length','0')
                    self.send_header('Retry-After','3'); event.update(refusal=int(case),wait=3,sent=time.monotonic()-t0)
                    self.end_headers();return
            if case=='fallback' and body and a>0 and ordinal<=width:
                time.sleep(.35)
                self.send_response(416);self.send_header('Content-Length','0');event.update(status=416)
                self.end_headers();return
            ver='B'  if self.path.startswith('/B/') or (case=='mixedtag' and a>=n//2) else 'A'
            self.send_response(206 if m else 200);self.send_header('Accept-Ranges','bytes')
            self.send_header('Content-Type','application/octet-stream')
            self.send_header('ETag','"2"' if ver=='B' and case!='rotate' else '"1"')
            self.send_header('Content-Length',str(b-a+1))
            if m:self.send_header('Content-Range',f'bytes {a}-{b}/{n}')
            self.end_headers()
            if case=='stale' and body and ordinal<=width:
                self.wfile.write(b'A'*262144);event.update(prefix=262144)
                time.sleep(.30*(ordinal-1));self.close_connection=True;return
            try:self.wfile.write(ver.encode()*(b-a+1))
            except OSError:pass
    with tempfile.TemporaryDirectory(dir='/disk' if case=='full' else None) as folder, ThreadingHTTPServer(('127.0.0.1',0),Handler) as srv:
        out=Path(folder)/'out';out.mkdir()
        th=threading.Thread(target=srv.serve_forever,args=(.015,),daemon=True);th.start()
        url=f'http://127.0.0.1:{srv.server_port}/'+('start' if case in ('rotate','changed','stable') else 'payload.bin')
        try:
            p=subprocess.run([binary,url,out],env=dict(os.environ,HOME=folder,MAGLEV_PARTS=str(parts)),capture_output=True,timeout=35)
            code=p.returncode;err=p.stderr.decode(errors='replace')[-1500:]
        except subprocess.TimeoutExpired:code=-1;err='timeout'
        finally:srv.shutdown();th.join()
        path=out/'payload.bin';data=path.read_bytes() if path.exists() else None
        ok=outcome(case,code,data,n)
        refusal=next((v for v in events if 'refusal' in v),None)
        same=[v['t']-refusal['sent'] for v in events if refusal and v['t']>refusal['sent'] and v['a']==refusal['a'] and v.get('body')]
        return dict(case=case,parts=parts,exit=code,expected=n,events=events,stderr=err,ok=ok,published=data is not None,
            a=(data or b'').count(b'A'),b=(data or b'').count(b'B'),sha256=hashlib.sha256(data).hexdigest() if data!=None else None,
            followup_s=gaps(events),same_offset_retry_s=min(same,default=None),files={str(f.relative_to(out)):f.stat().st_size for f in out.rglob('*') if f.is_file()})
if __name__=='__main__':
    info=isolate()
    binary=Path('/engines')/sys.argv[1]
    with open(sys.argv[2],'x') as log:
        for case in ['stale','fallback','stable','rotate','changed','mixedtag','full','429','503','502']:
            for parts in ((0,2) if case in ("stale","fallback") else (0,8)):
                row=trial(binary,case,parts)
                print(json.dumps(dict(row,**info,binary=hashlib.sha256(binary.read_bytes()).hexdigest())),file=log,flush=True)
