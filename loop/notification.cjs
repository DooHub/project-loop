const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const quotePowerShell = value => "'" + String(value).replaceAll("'", "''") + "'";
const encodePowerShell = command => Buffer.from(command, 'utf16le').toString('base64');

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
    let sound;
    try { sound = soundPath(project); }
    catch { sound = path.join(__dirname, 'Sound', 'Everything_Aligned.mp3'); }
    const script = path.join(__dirname, 'dialog.ps1');
    const notification = '& ' + quotePowerShell(script)
      + ' -Mode done -Turn ' + quotePowerShell(id ?? 0)
      + ' -ProjectRoot ' + quotePowerShell(project)
      + ' -SoundPath ' + quotePowerShell(sound);
    // Start-Process gives the GUI its own Windows process without DETACHED_PROCESS,
    // which can cause Windows PowerShell to exit before running a script.
    const launch = 'Start-Process -FilePath '
      + quotePowerShell(path.join(process.env.SystemRoot || 'C:/Windows',
        'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'))
      + ' -WindowStyle Hidden -ArgumentList '
      + "'-NoProfile','-ExecutionPolicy','RemoteSigned','-STA','-EncodedCommand',"
      + quotePowerShell(encodePowerShell(notification));
    const result = spawnSync('powershell.exe', ['-NoProfile', '-EncodedCommand', encodePowerShell(launch)], {
      encoding: 'utf8', windowsHide: true, timeout: 10000
    });
    if (result.status !== 0) {
      console.error('완료 알림 실행 실패. ' + (result.error?.message || result.stderr));
    }
    return;
  }
  const result = spawnSync('powershell.exe', args, {
    encoding: 'utf8', windowsHide: true, timeout: 90000
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

module.exports = { soundPath, showDialog };
