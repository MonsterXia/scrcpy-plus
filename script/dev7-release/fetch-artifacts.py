"""Read-only, source-pinned artifact download and ZIP verification for dev.7."""
import concurrent.futures, hashlib, json, os, shutil, stat, subprocess, sys, zipfile
from pathlib import Path, PurePosixPath
REPO='MonsterXia/scrcpy-plus'; VERSION='1.0.5-dev.7'

def require(value, message):
    if not value: raise RuntimeError(message)

def api(endpoint):
    return json.loads(subprocess.check_output(['gh','api',f'repos/{REPO}/{endpoint}']))

def digest(file):
    h=hashlib.sha256()
    with Path(file).open('rb') as stream:
        for chunk in iter(lambda:stream.read(1024*1024),b''): h.update(chunk)
    return h.hexdigest()

def run_jobs(run):
    jobs = {}
    for attempt in range(1, run["run_attempt"] + 1):
        for job in api(f"actions/runs/{run['id']}/attempts/{attempt}/jobs?per_page=100")["jobs"]:
            jobs[job["name"]] = {**job, "attempt": attempt}
    return list(jobs.values())

def download_archive(asset, output, config):
    require(asset["digest"].startswith("sha256:") and len(asset["digest"]) == 71, "Archive digest missing")
    part = output.with_suffix(".zip.part")
    if not output.exists():
        try:
            with part.open("wb") as stream:
                result = subprocess.run(["gh", "api", f"repos/{REPO}/actions/artifacts/{asset['id']}/zip"],
                                        stdout=stream, stderr=subprocess.DEVNULL, timeout=900)
            if result.returncode == 0:
                require("sha256:" + digest(part) == asset["digest"], "ZIP digest differs")
                require(part.stat().st_size == asset["size_in_bytes"], "ZIP size differs")
                part.rename(output)
        except subprocess.TimeoutExpired:
            print(f"{asset['name']}: direct ZIP transfer timed out", flush=True)
        finally:
            part.unlink(missing_ok=True)
    require(output.exists(), "Artifact transfer failed")
    require("sha256:" + digest(output) == asset["digest"], "Archive digest differs")

def extract(archive, dest, expected):
    require(not dest.exists(),'Extraction directory must be new')
    with zipfile.ZipFile(archive) as zipped:
        entries=zipped.infolist();require(len(entries)<=40 and sum(e.file_size for e in entries)<2*1024**3,'ZIP limits exceeded')
        files=set();seen=set()
        for e in entries:
            name=e.orig_filename;parts=name.rstrip('/').split('/')
            require(name and '\\' not in name and '\x00' not in name and ':' not in name and not PurePosixPath(name).is_absolute() and all(p not in ('','.','..') for p in parts),'Unsafe ZIP path')
            require(name.casefold() not in seen,'Duplicate ZIP entry');seen.add(name.casefold())
            kind=stat.S_IFMT(e.external_attr>>16)
            require(kind in (0,stat.S_IFREG,stat.S_IFDIR) and not e.flag_bits&1,'Unsafe ZIP type')
            if e.is_dir():require(name.rstrip('/')==VERSION and kind!=stat.S_IFREG,'Unexpected ZIP directory')
            else:
                require(kind!=stat.S_IFDIR and len(parts)==2 and parts[0]==VERSION and parts[1] in expected,'Unexpected ZIP file')
                require(e.file_size>0,'Empty ZIP file');files.add(parts[1])
        require(files==expected,'Missing artifact files')
        dest.mkdir(parents=True)
        for e in entries:
            if e.is_dir():continue
            target=dest/e.filename;target.parent.mkdir(exist_ok=True)
            with zipped.open(e) as src,target.open('xb') as out:shutil.copyfileobj(src,out)

def verify_draft_identity(previous, assets, release_id, source):
    require(previous.get('passed') is True and previous.get('draft') is True and previous.get('mode')=='draft', 'Draft download audit required')
    require(previous['releaseId']==release_id and previous['sourceCommit']==source and previous['tag']=='v'+VERSION, 'Draft audit identity differs')
    expected=sorted((a['id'],a['name'],a['size'],a['sha256']) for a in previous['downloadedAndVerified'])
    actual=sorted((a['id'],a['name'],a['size'],a['digest'].removeprefix('sha256:')) for a in assets)
    require(actual==expected, 'Published assets differ from downloaded draft assets')

def main():
    cfg=json.loads(Path(sys.argv[1]).read_text());source=cfg['source'];run_id=cfg['run'];root=Path(cfg['root']).resolve()
    require(len(source)==40 and all(c in '0123456789abcdef' for c in source),'Invalid source SHA')
    run=api(f'actions/runs/{run_id}')
    require(run['name']=='Release Build' and run['event']=='workflow_dispatch' and run['head_branch']=='master' and run['head_sha']==source and run['conclusion']=='success' and run['status']=='completed','Wrong or unsuccessful release build')
    require(run['repository']['full_name']==REPO and run['head_repository']['full_name']==REPO,'Wrong repository')
    pr=api('pulls/329');require(pr['merged'] and pr['merge_commit_sha']==source,'Release source differs from merged preparation PR')
    jobs=run_jobs(run);require({j['name'] for j in jobs}=={'release-source','ios-wda / wda','macos-release','windows-release'} and all(j['conclusion']=='success' for j in jobs),'Release jobs incomplete')
    artifacts=api(f'actions/runs/{run_id}/artifacts')['artifacts']
    require({a['name'] for a in artifacts}=={'unsigned-wda','macos-release-arm64','windows-release-x64'},'Unexpected artifact set')
    required={
        'windows-release-x64':{f'Scrcpy Plus-{VERSION}-win-x64.exe',f'Scrcpy Plus-{VERSION}-win-x64.exe.blockmap','latest.yml','verification-win-x64.json','ios-sign-relink-x86_64-pc-windows-msvc.tar.gz'},
        'macos-release-arm64':{f'Scrcpy Plus-{VERSION}-mac-arm64.zip',f'Scrcpy Plus-{VERSION}-mac-arm64.zip.blockmap',f'Scrcpy Plus-{VERSION}-mac-arm64.dmg',f'Scrcpy Plus-{VERSION}-mac-arm64.dmg.blockmap','latest-mac.yml','verification-mac-arm64.json','verification-notary-mac-arm64.json',f'scrcpy-plus-cli-{VERSION}.tgz','ios-sign-relink-aarch64-apple-darwin.tar.gz'},
    }
    root.mkdir(parents=True,exist_ok=True)
    def fetch(a):
        require(not a['expired'] and a['workflow_run']['head_sha']==source,'Expired or wrong-source artifact')
        require(a.get('digest','').startswith('sha256:') and len(a['digest'])==71,'Missing artifact digest')
        archive=root/(a['name']+'.zip')
        download_archive(a,archive,cfg)
        dest=root/a['name']
        if not dest.exists(): extract(archive,dest,required[a['name']])
        with zipfile.ZipFile(archive) as z:
            for item in z.infolist():
                if item.is_dir():continue
                with z.open(item) as f: require(hashlib.file_digest(f,'sha256').hexdigest()==digest(dest/item.filename),'Extracted file differs')
        print(a['name']+': downloaded and verified',flush=True)
        return {k:a[k] for k in ('id','name','digest','size_in_bytes')}
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        records=list(pool.map(fetch,[a for a in artifacts if a['name'] in required]))
    (root/'build-source.json').write_text(json.dumps({'sourceCommit':source,'runId':run_id,'runAttempt':run['run_attempt'],'runUrl':run['html_url'],'artifacts':records,'jobs':[{k:j[k] for k in ('id','name','conclusion','started_at','completed_at','attempt','html_url')} for j in jobs]},indent=2)+'\n')
if __name__=='__main__':main()
