import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

// On Vercel the project directory (/var/task) is not writable, so use the
// ephemeral /tmp directory there. Locally, keep the cache in the project.
const CACHE_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'chameleon-ai-cache')
  : path.join(process.cwd(), '.cache');

function ensureCacheDir(): boolean {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

const CACHE_VERSION = 'v5';

function getCacheFilePath(fileContent: string, task: string, language: string): string {
  // Generate a SHA-256 hash representing the text content + task details
  const contentHash = crypto.createHash('sha256').update(fileContent).digest('hex');
  const safeLang = language.toLowerCase().replace(/[^a-z0-9]/g, '');
  return path.join(CACHE_DIR, `${contentHash}-${task}-${safeLang}-${CACHE_VERSION}.json`);
}

export async function getCachedAIResult(fileContent: string, task: string, language: string): Promise<any | null> {
  if (!ensureCacheDir()) return null;
  try {
    const filePath = getCacheFilePath(fileContent, task, language);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (raw.includes('LATEX_TOKEN')) {
        console.warn(`[AI Cache Stale] Removing corrupted cache file: ${filePath}`);
        try { fs.unlinkSync(filePath); } catch (_) {}
        return null;
      }
      const parsed = JSON.parse(raw);
      console.log(`[AI Cache Hit] Loaded persistent result for task: ${task}, lang: ${language}`);
      return parsed.data;
    }
  } catch (err) {
    console.error('[AI Cache Get Error]:', err);
  }
  return null;
}

export async function setCachedAIResult(fileContent: string, task: string, language: string, data: any): Promise<void> {
  if (!ensureCacheDir()) return;
  try {
    const filePath = getCacheFilePath(fileContent, task, language);
    const payload = {
      timestamp: Date.now(),
      task,
      language,
      data
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
    console.log(`[AI Cache Set] Saved persistent result for task: ${task}, lang: ${language}`);
  } catch (err) {
    console.error('[AI Cache Set Error]:', err);
  }
}
