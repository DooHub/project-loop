const fs = require('node:fs');

function readTranscript(file) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
      .filter(line => line.trim()).map(line => {
        try { return JSON.parse(line); } catch { return null; }
      });
  } catch (error) {
    if (['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) return [];
    throw error;
  }
}

function isUserPrompt(entry) {
  if (entry?.type !== 'user' || entry.isSidechain) return false;
  const content = entry.message?.content;
  return typeof content === 'string'
    || (Array.isArray(content) && content.some(block => block.type === 'text'));
}

function captureStart(event, previousUuid) {
  const entries = readTranscript(event.transcript_path);
  const index = entries.findLastIndex(isUserPrompt);
  const entry = entries[index];
  const content = entry?.message?.content;
  const text = Array.isArray(content)
    ? content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    : content;
  const current = entry?.uuid && entry.uuid !== previousUuid && text === event.prompt;
  return { start: current ? index : entries.length, uuid: current ? entry.uuid : null };
}

function readUsage(source, entries) {
  const promptIndex = entries.findIndex(entry => isUserPrompt(entry)
    && source.prompt_id && (entry.promptId === source.prompt_id || entry.turnPromptId === source.prompt_id));
  const anchored = source.prompt_uuid
    ? entries.findIndex(entry => entry?.uuid === source.prompt_uuid)
    : promptIndex >= 0 ? promptIndex : source.start_line;
  if (anchored < 0 || anchored > entries.length) return null;
  const messages = new Map();
  let promptUuid = source.prompt_uuid;
  for (let index = anchored; index < entries.length; index++) {
    const entry = entries[index];
    if (isUserPrompt(entry)) {
      if ((promptUuid && entry.uuid !== promptUuid) || messages.size) break;
      promptUuid = entry.uuid ?? null;
    }
    if (entry?.type !== 'assistant' || entry.isSidechain) continue;
    const message = entry.message;
    if (!message?.id) continue;
    const usage = message.usage;
    const values = [usage?.input_tokens, usage?.output_tokens,
      usage?.cache_read_input_tokens ?? 0, usage?.cache_creation_input_tokens ?? 0];
    const valid = values.every(value => Number.isSafeInteger(value) && value >= 0);
    const previous = messages.get(message.id);
    if (valid) {
      messages.set(message.id, {
        input: Math.max(previous?.input ?? 0, values[0] + values[2] + values[3]),
        output: Math.max(previous?.output ?? 0, values[1])
      });
    } else if (!previous) {
      messages.set(message.id, null);
    }
  }
  return { uuid: promptUuid, messages };
}

module.exports = { captureStart, readTranscript, readUsage };
