const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const yaml = require('js-yaml')

test('CI classifies complete Git ranges and validates documentation diffs', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-ci-docs-'))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const cwd = path.join(temp, 'repo')
  fs.mkdirSync(path.join(cwd, 'script'), { recursive: true })
  fs.copyFileSync(path.resolve(__dirname, '../script/check-ci-docs.sh'), path.join(cwd, 'script/check-ci-docs.sh'))
  const workflow = yaml.load(fs.readFileSync(path.resolve(__dirname, '../.github/workflows/ci.yml'), 'utf8'))
  const classify = workflow.jobs.changes.steps.find(step => step.id === 'classify').run
  const output = path.join(temp, 'output')
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '--quiet')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'user.name', 'CI test')
  git('config', 'core.autocrlf', 'false')
  function commit(file, contents) {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true })
    fs.writeFileSync(path.join(cwd, file), contents)
    git('add', '-A')
    git('-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture')
    return git('rev-parse', 'HEAD')
  }
  function check(range, docsOnly, success = true) {
    fs.writeFileSync(output, '')
    const bash = process.platform === 'win32'
      ? path.join(process.env.ProgramFiles || 'C:/Program Files', 'Git/bin/bash.exe')
      : 'bash'
    const result = spawnSync(bash, ['-e', '-o', 'pipefail', '-c', classify], {
      cwd, env: { ...process.env, GITHUB_OUTPUT: output, DIFF_RANGE: range }, encoding: 'utf8',
    })
    if (result.error) throw result.error
    assert.equal(result.status === 0, success, range + '\n' + result.stderr + result.stdout)
    assert.equal(fs.readFileSync(output, 'utf8').trim(), docsOnly ? 'docs_only=true' : '', range)
  }

  const base = commit('README.md', 'Start\n')
  check(base + '..' + base, false)
  check('missing..HEAD', false)
  const docs = commit('docs/nested/使用 guide.md', 'First line  \nSecond line\n')
  check(base + '...' + docs, true)
  check(base + '..' + docs, true)
  git('switch', '--quiet', '--detach', base)
  const newBase = commit('src/app.ts', 'base-only change\n')
  check(newBase + '...' + docs, true)
  check(newBase + '..' + docs, false)
  git('switch', '--quiet', '--detach', docs)
  for (const input of ['vendor/native-video/README.md', 'docs/releases/evidence.json',
    '.agents/skills/scrcpy-plus-automation/SKILL.md', '.github/workflows/ci.yml']) {
    commit(input, 'input\n')
    check('HEAD^..HEAD', false)
  }
  git('mv', 'vendor/native-video/README.md', 'docs/moved.md')
  commit('docs/moved.md', 'input\n')
  check('HEAD^..HEAD', false)
  commit('docs/moved.md', 'Documentation follow-up\n')
  check('HEAD^..HEAD', true)
  check(base + '...HEAD', false)
  commit('docs/moved.md', '<<<<<<< branch\n')
  check('HEAD^..HEAD', false, false)
  commit('script/check-ci-docs.sh', 'exit 23\n')
  check('HEAD^..HEAD', false)
})
