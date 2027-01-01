// What a new person does, with the commands of the README: install, show, comment, wait, reply, stop, start again.
// For CI only. It installs the package for real, writes the skill into the home folder, and stops every talkboard server of this user.
import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, renameSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const [tarball] = process.argv.slice(2)
assert.ok(tarball, 'Which package? node scripts/first-run.js talkboard.tgz')
const windows = process.platform === 'win32'
const text = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n') // Git may check files out with the line ends of Windows
const commands = [...text('README.md').matchAll(/```(?:bash|bat)\n([^]*?)```/g)].map((m) => m[1].trim())
/** The command of the README that has `words` in it. */
const told = (words) => commands.find((c) => c.includes(words)) ?? assert.fail(`the README has no command with ${words}`)
const stop = told(windows ? 'Stop-Process' : 'pkill')

const cwd = mkdtempSync(join(tmpdir(), 'first-run-')) // not the repository, as for a person
/** Runs a line in the shell the README names: Command Prompt on Windows, bash elsewhere. */
const run = (line) => {
  console.log(`\n> ${line}`)
  const options = { cwd, encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'inherit'] }
  const out = windows ? execSync(line, options) : execFileSync('bash', ['-c', line], options)
  console.log(out)
  return out
}

run(told('npm install -g').replace(/https:\S+/, `"${resolve(tarball)}"`))

const shown = run(told('| talkboard show -'))
assert.doesNotMatch(shown, /not checked/, 'the browser was found and started')
const address = shown.match(/published checkout v1: (http:\S+)/)[1]

run(told(windows ? 'USERPROFILE' : 'guide --skill'))
assert.equal(text(join(homedir(), '.claude/skills/talkboard/SKILL.md')), text('skills/talkboard/SKILL.md'))

const sent = await fetch(new URL('/api/boards/checkout/comments', address), {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ comments: [{ key: null, label: '', text: 'Who pays – 誰?', version: 1 }] }),
})
assert.equal(sent.status, 200)
assert.match(run('talkboard wait checkout --timeout 30'), /person: Who pays – 誰\?/)
run('talkboard reply checkout/1 "The customer, 客."')

/** The command of the README ends the server; it may take a moment. */
const stopped = async () => {
  run(stop)
  const answers = () => fetch(address).then((res) => res.text()).then(() => true, () => false)
  for (const end = Date.now() + 10000; await answers(); await new Promise((r) => setTimeout(r, 200))) assert.ok(Date.now() < end, 'the server still answers')
}
await stopped()
assert.match(run('talkboard comments checkout --all'), /person: Who pays – 誰\?\n {2}agent: The customer, 客\./, 'the next command starts it again, with the board and its comments')
renameSync(cwd, `${cwd}-done`) // Windows refuses this while the server runs in the folder
renameSync(`${cwd}-done`, cwd)
await stopped()
