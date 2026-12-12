const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { parseArgs } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const renderReport = require('./report.cjs');
const claude = require('./claude.cjs');
const { showDialog } = require('./notification.cjs');

function validMinutes(input) {
  return input != null && /^\d+(\.\d+)?$/.test(String(input))
    && Number.isFinite(Number(input));
}

function createRecorder(project, dialog = (mode, id) => showDialog(project, mode, id)) {
  const root = path.resolve(project);
  const db = new DatabaseSync(path.join(root, 'loop-data.sqlite'));
  db.exec('PRAGMA busy_timeout=15000');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('CREATE TABLE IF NOT EXISTS project(id INTEGER PRIMARY KEY, minutes REAL)');
    db.exec('CREATE TABLE IF NOT EXISTS turns(id INTEGER PRIMARY KEY, session TEXT, turn TEXT, started INTEGER, ended INTEGER, status TEXT, review REAL, input INTEGER DEFAULT 0, output INTEGER DEFAULT 0, samples INTEGER DEFAULT 0, missing INTEGER DEFAULT 0, UNIQUE(session,turn))');
    const columns = db.prepare('PRAGMA table_info(turns)').all();
    if (!columns.some(column => column.name === 'agent')) {
      db.exec("ALTER TABLE turns ADD COLUMN agent TEXT NOT NULL DEFAULT 'codex'");
    }
    db.exec('CREATE TABLE IF NOT EXISTS claude_sources(turn_id INTEGER PRIMARY KEY, transcript_path TEXT NOT NULL, start_line INTEGER NOT NULL, prompt_uuid TEXT)');
    db.exec('CREATE TABLE IF NOT EXISTS claude_usage(transcript_path TEXT, message_id TEXT, turn_id INTEGER NOT NULL, input INTEGER DEFAULT 0, output INTEGER DEFAULT 0, valid INTEGER DEFAULT 0, PRIMARY KEY(transcript_path,message_id))');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }
  let notifications = [];

  function syncClaudeUsage() {
    const transcripts = new Map();
    for (const source of db.prepare('SELECT claude_sources.*, turns.turn AS prompt_id FROM claude_sources JOIN turns ON turns.id=claude_sources.turn_id ORDER BY turn_id').all()) {
      if (!transcripts.has(source.transcript_path)) {
        transcripts.set(source.transcript_path, claude.readTranscript(source.transcript_path));
      }
      const usage = claude.readUsage(source, transcripts.get(source.transcript_path));
      if (!usage) continue;
      for (const [message, tokens] of usage.messages) {
        db.prepare('INSERT INTO claude_usage VALUES(?,?,?,?,?,?) ON CONFLICT(transcript_path,message_id) DO UPDATE SET input=max(input,excluded.input), output=max(output,excluded.output), valid=max(valid,excluded.valid)').run(
          source.transcript_path, message, source.turn_id,
          tokens?.input ?? 0, tokens?.output ?? 0, Number(Boolean(tokens))
        );
      }
      if (usage.uuid) {
        db.prepare('UPDATE claude_sources SET prompt_uuid=? WHERE turn_id=?').run(
          usage.uuid, source.turn_id
        );
      }
    }
    for (const total of db.prepare('SELECT turn_id, sum(input) AS input, sum(output) AS output, sum(valid) AS samples, count(*)-sum(valid) AS missing FROM claude_usage GROUP BY turn_id').all()) {
      db.prepare('UPDATE turns SET input=?, output=?, samples=?, missing=? WHERE id=?').run(
        total.input, total.output, total.samples, total.missing, total.turn_id
      );
    }
  }

  function report() {
    const rows = db.prepare('SELECT * FROM turns ORDER BY id DESC').all();
    const preparation = db.prepare('SELECT minutes FROM project').get()?.minutes;
    const file = path.join(root, 'Project_report.html');
    const temporaryFile = file + '.' + process.pid;
    fs.writeFileSync(temporaryFile, renderReport(rows, preparation));
    fs.renameSync(temporaryFile, file);
  }

  function processEvent(event, agent = 'codex') {
    if (!event.session_id) return {};
    const session = agent === 'claude' ? 'claude:' + event.session_id : event.session_id;
    let turn = event.turn_id;
    if (agent === 'claude') {
      const previous = db.prepare(
        "SELECT turn FROM turns WHERE session=? AND agent='claude' ORDER BY id DESC LIMIT 1"
      ).get(session);
      turn = event.prompt_id || (event.hook_event_name === 'UserPromptSubmit'
        ? randomUUID() : previous?.turn);
    }
    if (!turn) return {};
    const key = [session, turn];
    const findTurn = () => db.prepare(
      'SELECT * FROM turns WHERE session=? AND turn=?'
    ).get(...key);

    switch (event.hook_event_name) {
      case 'UserPromptSubmit': {
        if (findTurn()) break;
        if (!db.prepare('SELECT 1 FROM project').get()) {
          const value = dialog('initial');
          if (!validMinutes(value)) {
            return { decision: 'block', reason: '준비 소요 시간을 입력한 뒤 다시 요청해 주세요.' };
          }
          db.prepare('INSERT INTO project VALUES(1,?)').run(Number(value));
        } else {
          const previous = db.prepare(
            "SELECT id, review FROM turns WHERE ended IS NOT NULL AND status LIKE '응답 종료%' ORDER BY ended DESC, id DESC LIMIT 1"
          ).get();
          if (previous && previous.review == null) {
            const value = dialog('review', previous.id);
            if (!validMinutes(value)) {
              return { decision: 'block', reason: '검토 시간을 입력한 뒤 다시 요청해 주세요.' };
            }
            db.prepare('UPDATE turns SET review=? WHERE id=?').run(Number(value), previous.id);
          }
        }
        // Recover a session whose previous interruption or shutdown hook was lost.
        db.prepare("UPDATE turns SET ended=?, status='중단' WHERE session=? AND ended IS NULL")
          .run(Date.now(), session);
        db.prepare(
          "INSERT OR IGNORE INTO turns(session,turn,started,status,agent) VALUES(?,?,?,'진행 중',?)"
        ).run(...key, Date.now(), agent);
        if (agent === 'claude' && event.transcript_path) {
          const previous = db.prepare(
            'SELECT prompt_uuid FROM claude_sources WHERE transcript_path=? ORDER BY turn_id DESC LIMIT 1'
          ).get(event.transcript_path);
          const start = claude.captureStart(event, previous?.prompt_uuid);
          db.prepare('INSERT INTO claude_sources VALUES(?,?,?,?)').run(
            findTurn().id, path.resolve(event.transcript_path), start.start, start.uuid
          );
        }
        break;
      }
      case 'PostModelRequest': {
        const usage = event.token_usage;
        const valid = [usage?.input_tokens, usage?.output_tokens].every(
          value => Number.isSafeInteger(value) && value >= 0
        );
        db.prepare(
          'UPDATE turns SET input=input+?,output=output+?,samples=samples+?,missing=missing+? WHERE session=? AND turn=?'
        ).run(valid ? usage.input_tokens : 0, valid ? usage.output_tokens : 0,
          Number(valid), Number(!valid), ...key);
        break;
      }
      case 'SessionEnd':
      case 'StopFailure':
      case 'Interrupt':
      case 'Stop': {
        const row = findTurn();
        if (!row || row.ended != null) break;
        // Another Stop hook can continue the turn, so only its final Stop completes it.
        if (agent === 'claude' && event.stop_hook_active) break;
        const completed = event.hook_event_name === 'Stop';
        const status = completed ? '응답 종료'
          : event.hook_event_name === 'StopFailure' ? '오류' : '중단';
        db.prepare('UPDATE turns SET ended=?,status=? WHERE id=?').run(Date.now(), status, row.id);
        if (completed) notifications.push(row.id);
        break;
      }
    }
    return {};
  }

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      syncClaudeUsage();
      const result = action();
      syncClaudeUsage();
      report();
      db.exec('COMMIT');
      const completed = notifications;
      notifications = [];
      for (const id of completed) dialog('done', id);
      return result;
    } catch (error) {
      notifications = [];
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }

  function review(id, value) {
    if (!Number.isSafeInteger(Number(id)) || Number(id) < 1 || !validMinutes(value)) {
      throw Error('Use review <positive task id> <minutes>');
    }
    const result = db.prepare('UPDATE turns SET review=? WHERE id=?').run(Number(value), Number(id));
    if (!result.changes) throw Error('Unknown turn');
  }

  return { db, transaction, processEvent, review, close: () => db.close() };
}

function run() {
  const { values, positionals } = parseArgs({
    options: { project: { type: 'string' } }, allowPositionals: true
  });
  const [command, id, value] = positionals;
  if (!['hook', 'claude-hook', 'report', 'review'].includes(command)) {
    throw Error('Use hook, claude-hook, report, or review <id> <minutes> [--project <directory>]');
  }
  const hook = command === 'hook' || command === 'claude-hook';
  const event = hook ? JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')) : null;
  const recorder = createRecorder(values.project || event?.cwd || process.cwd());
  try {
    if (hook) {
      const agent = command === 'claude-hook' ? 'claude' : 'codex';
      try {
        console.log(JSON.stringify(recorder.transaction(() => recorder.processEvent(event, agent))));
      } catch (error) {
        if (event.hook_event_name !== 'UserPromptSubmit') throw error;
        console.log(JSON.stringify({
          decision: 'block', reason: '작업 기록을 시작할 수 없습니다. ' + error.message
        }));
      }
    } else if (command === 'review') {
      recorder.transaction(() => recorder.review(id, value));
    } else {
      recorder.transaction(() => {});
    }
  } finally {
    recorder.close();
  }
}

if (require.main === module) run();
module.exports = { createRecorder, validMinutes };
