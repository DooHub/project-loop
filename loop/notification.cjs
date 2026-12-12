const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

function soundPath(project) {
  const settingsFiles = [
    path.join(project, '.project-loop', 'settings.local.json'),
    path.join(project, 'loop', 'settings.local.json')
  ];
  const file = settingsFiles.find(file => fs.existsSync(file));
  let sound;
  if (file) {
    const settings = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    sound = settings.notification?.soundPath;
  }
  // A null or missing value selects the bundled default. "system" selects Windows sound.
  if (sound === 'system') return 'system';
  return path.resolve(__dirname, sound || 'Sound/Everything_Aligned.mp3');
}

function showDialog(project, mode, id) {
  const args = [
    '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-STA',
    '-File', path.join(__dirname, 'dialog.ps1'), '-Mode', mode,
    '-Turn', String(id ?? 0), '-ProjectRoot', project
  ];
  if (mode === 'done') {
    try { args.push('-SoundPath', soundPath(project)); }
    catch { args.push('-SoundPath', path.join(__dirname, 'Sound', 'Everything_Aligned.mp3')); }
    const child = spawn('powershell.exe', args, {
      detached: true, stdio: 'ignore', windowsHide: true
    });
    child.on('error', error => console.error('완료 알림 실행 실패. ' + error.message));
    child.unref();
    return;
  }
  const result = spawnSync('powershell.exe', args, {
    encoding: 'utf8', windowsHide: true, timeout: 90000
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

module.exports = { soundPath, showDialog };
