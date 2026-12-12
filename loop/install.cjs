const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const runtimeFiles = [
  'SKILL.md', 'main.cjs', 'install.cjs', 'claude.cjs', 'notification.cjs',
  'report.cjs', 'dialog.ps1', 'settings.example.json', 'Sound/Everything_Aligned.mp3', 'Manual.html'
];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporaryFile = file + '.' + process.pid;
  fs.writeFileSync(temporaryFile, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(temporaryFile, file);
}

function install(project, agent = 'codex') {
  if (!['codex', 'claude', 'both'].includes(agent)) {
    throw Error('Use --agent codex, claude, or both');
  }
  const root = fs.realpathSync(path.resolve(project));
  const agents = agent === 'both' ? ['codex', 'claude'] : [agent];
  const normalize = value => value.replaceAll('\\', '/').toLowerCase();
  const ownedScripts = [
    path.join(root, 'loop', 'main.cjs'),
    path.join(root, '.agents', 'skills', 'project-loop', 'main.cjs'),
    path.join(root, '.claude', 'skills', 'project-loop', 'main.cjs'),
    path.join(__dirname, 'main.cjs')
  ].map(normalize);

  // Validate all existing settings before copying files or writing configuration.
  const configurations = agents.map(name => {
    const file = path.join(root, name === 'codex' ? '.codex' : '.claude',
      name === 'codex' ? 'hooks.json' : 'settings.local.json');
    const config = fs.existsSync(file) ? readJson(file) : {};
    config.hooks ??= {};
    if (typeof config.hooks !== 'object' || Array.isArray(config.hooks)) {
      throw Error('Invalid hooks object in ' + file);
    }
    for (const groups of Object.values(config.hooks)) {
      if (!Array.isArray(groups) || groups.some(group => !Array.isArray(group.hooks))) {
        throw Error('Invalid hook list in ' + file);
      }
    }
    return { name, file, config };
  });

  const settingsFile = path.join(root, '.project-loop', 'settings.local.json');
  if (!fs.existsSync(settingsFile)) {
    const legacyFile = path.join(root, 'loop', 'settings.local.json');
    writeJson(settingsFile, readJson(fs.existsSync(legacyFile)
      ? legacyFile : path.join(__dirname, 'settings.example.json')));
  }

  for (const { name, file, config } of configurations) {
    const skill = path.join(root, name === 'codex' ? '.agents' : '.claude',
      'skills', 'project-loop');
    for (const relative of runtimeFiles) {
      const source = path.join(__dirname, relative);
      const target = path.join(skill, relative);
      if (normalize(source) === normalize(target)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target);
    }

    // Remove only this project's older registrations, including legacy node.exe commands.
    for (const [event, groups] of Object.entries(config.hooks)) {
      config.hooks[event] = groups.map(group => ({
        ...group,
        hooks: group.hooks.filter(handler => {
          const command = normalize(handler.command || '');
          const installedScript = /\/\.(?:agents|claude)\/skills\/project-loop\/main\.cjs"/.test(command);
          return !((installedScript || ownedScripts.some(script => command.includes('"' + script + '"')))
            && /\s(?:hook|claude-hook)(?:\s|$)/.test(command));
        })
      })).filter(group => group.hooks.length);
    }
    const script = path.join(skill, 'main.cjs').replaceAll('\\', '/');
    const projectPath = root.replaceAll('\\', '/');
    const command = 'node "' + script + '" ' + (name === 'codex' ? 'hook' : 'claude-hook')
      + ' --project "' + projectPath + '"';
    const events = name === 'codex'
      ? ['UserPromptSubmit', 'PostModelRequest', 'Stop', 'Interrupt']
      : ['UserPromptSubmit', 'Stop', 'Interrupt', 'StopFailure', 'SessionEnd'];
    for (const event of events) {
      config.hooks[event] ??= [];
      config.hooks[event].push({
        hooks: [{ type: 'command', command, timeout: event === 'Interrupt' ? 3 : 120 }]
      });
    }
    writeJson(file, config);
  }
  const manual = path.join(root, 'Manual.html');
  if (!fs.existsSync(manual)) fs.copyFileSync(path.join(__dirname, 'Manual.html'), manual);
  console.log('Project Loop 설치 완료. 대상 프로젝트 ' + root + ' · ' + agents.join(', '));
}

if (require.main === module) {
  const { values } = parseArgs({
    options: { project: { type: 'string' }, agent: { type: 'string', default: 'codex' } }
  });
  install(values.project || process.cwd(), values.agent);
}
module.exports = { install };

