if not __debug__: raise RuntimeError('Assertions must be enabled')
import json,subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parent
def api(s):return json.loads(subprocess.check_output(['gh','api','repos/MonsterXia/scrcpy-plus/'+s]))
def check(run,sha,path,jobs,event='workflow_dispatch'):
 info=api('actions/runs/'+str(run))
 assert info['head_sha']==sha and info['path'].split('@')[0]=='.github/workflows/'+path and info['event']==event and info['conclusion']=='success' and info['head_repository']['full_name']=='MonsterXia/scrcpy-plus',(info['html_url'],info['conclusion'])
 if event!='pull_request':assert info['head_branch']==('codex/release-1.0.5-dev.7-operations' if path=='plus-update-acceptance.yml' else 'master')
 actual={}
 for attempt in range(1,info['run_attempt']+1):
  for j in api(f'actions/runs/{run}/attempts/{attempt}/jobs?per_page=100')['jobs']:actual[j['name']]=j['conclusion']
 for job in jobs: assert actual.get(job)=='success',(job,actual)
 print(info['html_url'],sha[:8],actual)
if __name__=='__main__':
 head='6332645310f1f546952adb144e66c85adef2e34d'
 pr=api('pulls/329')
 assert pr['head']['sha']==head and pr['base']['ref']=='master' and pr['base']['repo']['full_name']=='MonsterXia/scrcpy-plus'
 check(48707229635,head,'ci.yml',['changes','test','ios-wda / wda','macos-package-arm64','windows-package'],'pull_request')
 if sys.argv[1]=='merge':
  assert not pr['draft'] and pr['state']=='open' and pr['mergeable'] and api('git/ref/heads/master')['object']['sha']=='8a99f671918df76d03085c5d2479565250ed0ac8'
  assert (root/'review.url').read_text().strip() in pr['body']
  assert not api('git/matching-refs/tags/v1.0.5-dev.7')
 else:
  cfg=json.loads((root/'config.json').read_text())
  source=cfg['source']
  assert pr['merged'] and pr['merge_commit_sha']==source
  check(cfg['ci'],source,'ci.yml',['changes','test','lint'],'push')
  check(cfg['run'],source,'build.yml',['release-source','ios-wda / wda','macos-release','windows-release'])
  which=sys.argv[1]
  check(cfg[which],'44411de84c80f9ee0561a3a260e1dbe5643e3269','plus-update-acceptance.yml',['update (windows-latest, x64, win-x64, windows-release-x64)','update (macos-15, arm64, mac-arm64, macos-release-arm64)'])
  for target in ['win-x64','mac-arm64']:
   report=json.loads((root/which/('plus-update-'+target)/'report.json').read_text())
   assert report['passed'] and report['target']==target and report['stable']=='1.0.4' and report['beta']==('1.0.5-dev.6' if which=='candidate' else '1.0.5-dev.7')
   assert [x['version'] for x in report['installers']]==['1.0.5-dev.6','1.0.5-dev.7']
   assert report['installers'][0]['sourceCommit']=='f124773d5e5afd348dc0426eeefbbfd115c20343'
   assert report['installers'][1]['sourceCommit']==source
   assert any(x['name']=='download-failed-and-retried' and x.get('blocked')==2 for x in report['candidate']['scenarios'])
   manifest=json.loads((root/'publication-manifest.json').read_text())
   assert next(x['sha256'] for x in manifest['platforms'] if x['platform']==target)==report['installers'][1]['sha256']
   print(target,which,'installed upgrade, channel and download recovery passed')
