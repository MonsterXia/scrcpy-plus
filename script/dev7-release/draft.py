if not __debug__: raise RuntimeError('Assertions must be enabled')
import concurrent.futures, subprocess, json, sys, hashlib, time
from pathlib import Path
from gate import api,root
cfg=json.loads((root/'config.json').read_text())
sha=cfg['source']; version='1.0.5-dev.7'; tag='v'+version; title='Scrcpy Plus '+version
url='https://github.com/MonsterXia/scrcpy-plus'
lock='heads/ops/prerelease-rotation-lock'
repo='repos/MonsterXia/scrcpy-plus/'
def write(endpoint,data,method='POST'):
 return json.loads(subprocess.check_output(['gh','api',repo+endpoint,'--method',method,'--input','-'],input=json.dumps(data).encode()))
def ensure_lock():
 assert api('git/ref/'+lock)['object']['sha']==sha
 assert api('releases/latest')['tag_name']=='v1.0.4'
def read_draft():
 ensure_lock()
 assert api('git/ref/tags/'+tag)['object']['sha']==sha
 rid=int((root/'draft-id.txt').read_text())
 r=api('releases/'+str(rid))
 assert r['id']==rid and r['tag_name']==tag and r['target_commitish']==sha and r['draft'] and r['prerelease'] and r['name']==title and r['body'].replace('\r\n','\n').strip()==body.strip()
 return r
def check_asset(a):
 f=expected[a['name']]
 assert a['state']=='uploaded' and a['size']==f['size'] and a['digest']=='sha256:'+f['sha256'],a['name']
mode=sys.argv[1]
m=json.loads((root/'publication-manifest.json').read_text())
assert m['sourceCommit']==sha and m['runId']==cfg['run'] and m['tag']==tag
expected={f['name']:f for f in m['files']}
assert len(expected)==16
for name,f in expected.items():
 path=root/'assets'/name
 assert path.stat().st_size==f['size'] and hashlib.file_digest(path.open('rb'),'sha256').hexdigest()==f['sha256']
notes=(root/'notes').read_text().replace('### ','## ')
body=f'''# {title}

开发预发布 / Beta release

{notes}
[Changes since dev.6]({url}/compare/v1.0.5-dev.6...{tag}) · [Source]({url}/tree/{sha})

## 构建与验证 / Build and verification

Windows x64 与 macOS arm64 已通过安装、启动和从 dev.6 原位升级的检查。Mac 应用和 DMG 已通过 Developer ID 签名、公证与 Gatekeeper 验证。Windows 安装包未签名。Mac 手动安装请选择 DMG，ZIP 供应用内更新使用。

Both platforms passed installation, startup and in-place upgrades from dev.6. The Mac app and DMG passed Developer ID, notarization and Gatekeeper checks. The Windows installer is unsigned. Use the DMG for manual installation on Mac. The ZIP is for in-app updates.

[Release Build]({m['runUrl']}) · [Installed upgrade checks]({url}/actions/runs/{cfg['candidate']}) · [SHA-256]({url}/releases/download/{tag}/SHA256SUMS.txt)

| Installer | SHA-256 |
| --- | --- |
'''+''.join('| '+p['installer']+' | '+p['sha256']+' |\n' for p in m['platforms'])
(root/'release-notes.md').write_text(body)
if mode=='draft':
 subprocess.run([sys.executable,str(root/'gate.py'),'candidate'],check=True)
if mode=='draft':
 assert api('releases/latest')['tag_name']=='v1.0.4'
 assert not any(r['tag_name']==tag for r in api('releases?per_page=100'))
 assert not api('git/matching-refs/tags/'+tag)
 assert api('pulls/329')['merge_commit_sha']==sha
 assert api('git/ref/heads/master')['object']['sha']==sha
 assert not api('git/matching-refs/'+lock)
 result=write('git/refs',{'ref':'refs/'+lock,'sha':sha})
 assert result['object']['sha']==sha
 (root/'lock.json').write_text(json.dumps(result))
 ensure_lock()
 assert not any(r['tag_name']==tag for r in api('releases?per_page=100'))
 assert not api('git/matching-refs/tags/'+tag)
 result=write('git/refs',{'ref':'refs/tags/'+tag,'sha':sha})
 assert result['object']['sha']==sha
 draft=write('releases',{'tag_name':tag,'target_commitish':sha,'name':title,'body':body,'draft':True,'prerelease':True,'make_latest':'false'})
 (root/'draft-id.txt').write_text(str(draft['id']))
 print('Verified draft',read_draft()['id'])
elif mode=='upload':
 draft=read_draft()
 for a in draft['assets']:check_asset(a)
 todo=set(expected)-{a['name'] for a in draft['assets']}
 def upload(name):
  asset=root/'assets'/name
  result=subprocess.run(['gh','release','upload',tag,str(asset),'-R','MonsterXia/scrcpy-plus'],stdout=subprocess.PIPE,timeout=1200)
  if result.returncode!=0:
   print('Recheck upload',name,result.stdout[:160],flush=True)
   return
  print('Uploaded',name,flush=True)
 with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(upload,sorted(todo,key=lambda n:-expected[n]['size'])))
 r=read_draft()
 for a in r['assets']:check_asset(a)
 assert len(r['assets'])==16
