const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { createRecorder } = require('./main.cjs');
const { soundPath } = require('./notification.cjs');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-test-'));
const source = path.join(directory, 'downloaded-skill');
const project = path.join(directory, 'project one 한글');
const otherProject = path.join(directory, 'project-two');
const recorders = [];
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const execute = (script, args, options = {}) => execFileSync(process.execPath,
  [script, ...args], { cwd: directory, ...options });
function install(target, agent = 'both') {
  execute(path.join(source, 'install.cjs'), ['--project', target, '--agent', agent]);
}
function append(file, entry) {
  fs.appendFileSync(file, JSON.stringify(entry) + '\n');
}
function user(uuid, text) {
  return { type: 'user', uuid, message: { role: 'user', content: text } };
}
function assistant(id, input, output, extra = {}) {
  return { type: 'assistant', message: { id, usage: {
    input_tokens: input, output_tokens: output, cache_read_input_tokens: 2,
    cache_creation_input_tokens: 3
  } }, ...extra };
}

async function test() {
  fs.cpSync(__dirname, source, { recursive: true });
  fs.mkdirSync(project);
  fs.mkdirSync(otherProject);

  // Reproduce a GitHub skill download outside both target projects.
  install(project);
  install(otherProject);
  const codexFile = path.join(project, '.codex', 'hooks.json');
  const claudeFile = path.join(project, '.claude', 'settings.local.json');
  const codex = readJson(codexFile);
  const claude = readJson(claudeFile);
  assert.equal(Object.keys(codex.hooks).length, 4);
  assert.equal(Object.keys(claude.hooks).length, 5);
  const unrelated = { hooks: [{ type: 'command', command: 'echo existing' }] };
  codex.hooks.UserPromptSubmit.unshift(unrelated);
  fs.writeFileSync(codexFile, '\uFEFF' + JSON.stringify(codex));
  const settingsFile = path.join(project, '.project-loop', 'settings.local.json');
  fs.writeFileSync(settingsFile, '{"notification":{"soundPath":"system"}}');
  install(project);
  install(project);
  assert.deepEqual(readJson(codexFile), codex);
  assert.deepEqual(readJson(claudeFile), claude);
  const movedProject = path.join(directory, 'moved-project');
  fs.cpSync(otherProject, movedProject, { recursive: true });
  fs.rmSync(source, { recursive: true, force: true });
  execute(path.join(movedProject, '.agents', 'skills', 'project-loop', 'install.cjs'),
    ['--project', movedProject, '--agent', 'both']);
  const movedHooks = readJson(path.join(movedProject, '.codex', 'hooks.json'));
  assert.equal(movedHooks.hooks.UserPromptSubmit.length, 1);
  assert.ok(movedHooks.hooks.UserPromptSubmit[0].hooks[0].command
    .includes(movedProject.replaceAll('\\', '/')));
  assert.ok(fs.existsSync(path.join(movedProject, 'Manual.html')));
  assert.equal(soundPath(project), 'system');
  fs.writeFileSync(settingsFile, '{"notification":{"soundPath":null}}');
  assert.equal(soundPath(project), path.join(__dirname, 'Sound', 'Everything_Aligned.mp3'));
  assert.ok(fs.statSync(soundPath(project)).size > 0);
  assert.equal(fs.existsSync(path.join(project, 'loop-data.sqlite')), false);
  for (const name of ['.agents', '.claude']) {
    const skill = path.join(project, name, 'skills', 'project-loop');
    for (const file of ['SKILL.md', 'main.cjs', 'install.cjs', 'claude.cjs', 'notification.cjs',
      'Sound/Everything_Aligned.mp3']) assert.ok(fs.existsSync(path.join(skill, file)), file);
  }

  // An installed command must resolve its explicit project from an unrelated cwd.
  const installedMain = path.join(project, '.agents', 'skills', 'project-loop', 'main.cjs');
  execute(installedMain, ['report', '--project', project]);
  assert.ok(fs.existsSync(path.join(project, 'Project_report.html')));
  assert.equal(fs.existsSync(path.join(directory, 'loop-data.sqlite')), false);
  assert.equal(fs.existsSync(path.join(project, '.agents', 'skills', 'loop-data.sqlite')), false);

  // Upgrade a pre-agent database without losing any values.
  const legacy = new DatabaseSync(path.join(otherProject, 'loop-data.sqlite'));
  legacy.exec("CREATE TABLE project(id INTEGER PRIMARY KEY, minutes REAL); INSERT INTO project VALUES(1,7)");
  legacy.exec('CREATE TABLE turns(id INTEGER PRIMARY KEY, session TEXT, turn TEXT, started INTEGER, ended INTEGER, status TEXT, review REAL, input INTEGER DEFAULT 0, output INTEGER DEFAULT 0, samples INTEGER DEFAULT 0, missing INTEGER DEFAULT 0, UNIQUE(session,turn))');
  legacy.prepare('INSERT INTO turns(session,turn,started,ended,status,review,input,output,samples,missing) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run('old', 'old', 100, 200, '응답 종료', 2, 4, 5, 1, 0);
  legacy.close();
  const other = createRecorder(otherProject, () => assert.fail('unexpected input'));
  recorders.push(other);
  other.transaction(() => {});
  assert.equal(other.db.prepare('SELECT agent FROM turns WHERE id=1').get().agent, 'codex');
  assert.equal(other.db.prepare('SELECT minutes FROM project').get().minutes, 7);

  let reply = '3';
  let alarms = 0;
  const recorder = createRecorder(project, mode => {
    if (mode === 'done') { alarms++; return; }
    return reply;
  });
  recorders.push(recorder);
  const run = (event, agent = 'codex') => recorder.transaction(() =>
    recorder.processEvent(event, agent));
  const codexEvent = (name, extra = {}) => ({
    hook_event_name: name, session_id: 'same-session', turn_id: '1', ...extra
  });
  reply = null;
  assert.equal(run(codexEvent('UserPromptSubmit')).decision, 'block');
  reply = '3';
  run(codexEvent('UserPromptSubmit'));
  run(codexEvent('UserPromptSubmit'));
  run(codexEvent('PostModelRequest', { token_usage: { input_tokens: 11, output_tokens: 5 } }));
  run(codexEvent('PostModelRequest', { token_usage: null }));
  run(codexEvent('Stop'));
  run(codexEvent('Stop'));
  assert.equal(alarms, 1);
  assert.equal(recorder.db.prepare('SELECT count(*) n FROM turns').get().n, 1);
  reply = null;
  assert.equal(run(codexEvent('UserPromptSubmit', { turn_id: '2' })).decision, 'block');
  reply = '1';
  run(codexEvent('UserPromptSubmit', { turn_id: '2' }));
  run(codexEvent('Interrupt', { turn_id: '2' }));
  assert.equal(recorder.db.prepare('SELECT status FROM turns WHERE id=2').get().status, '중단');

  // Claude usage is keyed by assistant message, so repeated stream snapshots count once.
  const transcript = path.join(directory, 'claude.jsonl');
  fs.writeFileSync(transcript, '');
  const claudeEvent = (name, prompt = 'p1') => ({
    hook_event_name: name, session_id: 'same-session', prompt_id: prompt,
    prompt: '첫 요청', transcript_path: transcript, cwd: project
  });
  run(claudeEvent('UserPromptSubmit'), 'claude');
  append(transcript, { type: 'session-owner' });
  append(transcript, { ...user('u1', '첫 요청'), promptId: 'p1' });
  append(transcript, assistant('m1', 10, 1));
  append(transcript, assistant('m1', 10, 5));
  append(transcript, assistant('side', 900, 900, { isSidechain: true }));
  run(claudeEvent('Stop'), 'claude');
  run(claudeEvent('Stop'), 'claude');
  let turn = recorder.db.prepare("SELECT * FROM turns WHERE agent='claude' AND turn='p1'").get();
  assert.deepEqual([turn.input, turn.output, turn.samples, turn.agent], [15, 5, 1, 'claude']);
  assert.equal(alarms, 2);
  append(transcript, assistant('late', 4, 2));
  recorder.transaction(() => {});
  turn = recorder.db.prepare('SELECT * FROM turns WHERE id=?').get(turn.id);
  assert.deepEqual([turn.input, turn.output, turn.samples], [24, 7, 2]);

  // Submission may fire before its transcript user entry has been appended.
  run(claudeEvent('UserPromptSubmit', 'p2'), 'claude');
  append(transcript, user('u2', '두 번째'));
  append(transcript, assistant('m1', 10, 9));
  append(transcript, assistant('m2', 20, 8));
  run(claudeEvent('Interrupt', 'p2'), 'claude');
  recorder.transaction(() => {});
  const second = recorder.db.prepare("SELECT * FROM turns WHERE agent='claude' AND turn='p2'").get();
  assert.deepEqual([second.input, second.output, second.status], [25, 8, '중단']);
  assert.equal(recorder.db.prepare("SELECT input FROM turns WHERE turn='p1' AND agent='claude'").get().input, 24);
  assert.equal(recorder.db.prepare("SELECT output FROM turns WHERE turn='p1' AND agent='claude'").get().output, 11);

  run(claudeEvent('UserPromptSubmit', 'p3'), 'claude');
  run(claudeEvent('StopFailure', 'p3'), 'claude');
  assert.equal(recorder.db.prepare("SELECT status FROM turns WHERE turn='p3'").get().status, '오류');
  run(claudeEvent('UserPromptSubmit', 'p4'), 'claude');
  run(claudeEvent('SessionEnd', 'p4'), 'claude');
  assert.equal(recorder.db.prepare("SELECT status FROM turns WHERE turn='p4'").get().status, '중단');

  recorder.transaction(() => recorder.review(1, '4.5'));
  assert.equal(recorder.db.prepare('SELECT review FROM turns WHERE id=1').get().review, 4.5);
  assert.throws(() => recorder.transaction(() => recorder.review(9999, '1')), /Unknown turn/);
  assert.equal(other.db.prepare('SELECT count(*) n FROM turns').get().n, 1);
  const html = fs.readFileSync(path.join(project, 'Project_report.html'), 'utf8');
  assert.ok(html.includes('claude') && html.includes('codex') && html.includes('11 (부분)'));

  // Concurrent report processes serialize against the same project database.
  await Promise.all(Array.from({ length: 3 }, () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [installedMain, 'report', '--project', project],
      { cwd: directory, stdio: 'pipe' });
    let stderr = '';
    child.stderr.on('data', data => { stderr += data; });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(Error(stderr)));
  })));
  if (process.platform === 'win32') {
    // Exercise the real launcher after its Node process exits, without opening a GUI.
    const skill = path.dirname(installedMain);
    const marker = path.join(project, 'notification-test.json');
    const mockDialog = [
      'param([string]$Mode,[int]$Turn,[string]$ProjectRoot,[string]$SoundPath)',
      'Start-Sleep -Milliseconds 500',
      '$result = @{mode=$Mode;turn=$Turn;project=$ProjectRoot;sound=$SoundPath} | ConvertTo-Json',
      '[IO.File]::WriteAllText((Join-Path $ProjectRoot "notification-test.json"),$result)'
    ].join('\n');
    fs.writeFileSync(path.join(skill, 'dialog.ps1'), '\uFEFF' + mockDialog);
    const runner = path.join(directory, 'notification-runner.cjs');
    const notification = path.join(skill, 'notification.cjs');
    fs.writeFileSync(runner, 'require(' + JSON.stringify(notification) + ').showDialog('
      + JSON.stringify(project) + ',"done",9999);');
    execute(runner, []);
    const deadline = Date.now() + 10000;
    while (!fs.existsSync(marker) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(fs.existsSync(marker), 'Notification must execute after the launcher exits');
    const launched = readJson(marker);
    assert.equal(launched.mode, 'done');
    assert.equal(launched.turn, 9999);
    assert.equal(launched.project, project);
    assert.equal(launched.sound, path.join(skill, 'Sound', 'Everything_Aligned.mp3'));
  }
  console.log('PASS isolated skill install, both agents, idempotency, project isolation, legacy migration, Codex lifecycle, Claude lifecycle, delayed/deduplicated tokens, review, concurrency and bundled sound');
}

test().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  for (const recorder of recorders) recorder.close();
  fs.rmSync(directory, { recursive: true, force: true });
});
