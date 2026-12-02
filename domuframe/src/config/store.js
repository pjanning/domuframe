/**
 * Atomic settings persistence. Writes go to a temporary file in the same
 * directory, are flushed, and then renamed over the target; the previous
 * version is kept as `<name>.previous`. Files are created with mode 0600
 * because settings may reveal household structure.
 * @module config/store
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export const MAX_SETTINGS_BYTES = 256 * 1024;

/**
 * @param {string} file
 * @param {string} content
 * @returns {Promise<{backup: string | null}>}
 */
export async function writeAtomic(file, content) {
  if (Buffer.byteLength(content) > MAX_SETTINGS_BYTES) throw new RangeError('settings exceed size limit');
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `.${path.basename(file)}.${randomBytes(6).toString('hex')}.tmp`);
  const handle = await fs.open(tmp, 'wx', 0o600);
  try {
    await handle.writeFile(content, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  let backup = null;
  try {
    backup = `${file}.previous`;
    await fs.copyFile(file, backup);
    await fs.chmod(backup, 0o600);
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'ENOENT') {
      await fs.rm(tmp, { force: true });
      throw err;
    }
    backup = null;
  }
  try {
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
  return { backup };
}

/**
 * Creates the settings file if it does not exist yet: from the first
 * existing source (e.g. a previous location), else from the template.
 * Never overwrites an existing file.
 * @param {string} file
 * @param {string} templateFile
 * @param {string[]} [sources] earlier locations to migrate from
 * @returns {Promise<false | 'template' | string>} what the file was created from
 */
export async function seedIfMissing(file, templateFile, sources = []) {
  try {
    await fs.access(file);
    return false;
  } catch {
    for (const source of sources) {
      try {
        await writeAtomic(file, await fs.readFile(source, 'utf8'));
        return source;
      } catch {
        // try the next source
      }
    }
    const template = await fs.readFile(templateFile, 'utf8');
    await writeAtomic(file, template);
    return 'template';
  }
}
