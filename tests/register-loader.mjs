import { existsSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const STUB_EXPO_CRYPTO_URL = 'partnerko-stub:expo-crypto';
const CANDIDATE_EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs'];

function resolveFilePath(basePath) {
  if (existsSync(basePath) && statSync(basePath).isFile()) {
    return pathToFileURL(basePath).href;
  }

  for (const ext of CANDIDATE_EXTENSIONS) {
    const withExt = `${basePath}${ext}`;
    if (existsSync(withExt) && statSync(withExt).isFile()) {
      return pathToFileURL(withExt).href;
    }
  }

  for (const ext of CANDIDATE_EXTENSIONS) {
    const indexPath = path.join(basePath, `index${ext}`);
    if (existsSync(indexPath) && statSync(indexPath).isFile()) {
      return pathToFileURL(indexPath).href;
    }
  }

  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-crypto') {
      return { url: STUB_EXPO_CRYPTO_URL, shortCircuit: true };
    }

    if (specifier.startsWith('@/')) {
      const target = resolveFilePath(path.join(SRC_DIR, specifier.slice(2)));
      if (target) {
        return { url: target, shortCircuit: true };
      }
    }

    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file://')
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const target = resolveFilePath(path.resolve(parentDir, specifier));
      if (target) {
        return { url: target, shortCircuit: true };
      }
    }

    return nextResolve(specifier, context);
  },

  load(url, context, nextLoad) {
    if (url === STUB_EXPO_CRYPTO_URL) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
import crypto from 'node:crypto';

export const CryptoDigestAlgorithm = {
  SHA1: 'SHA-1',
  SHA256: 'SHA-256',
  SHA384: 'SHA-384',
  SHA512: 'SHA-512',
  MD2: 'MD2',
  MD4: 'MD4',
  MD5: 'MD5',
};

export const CryptoEncoding = {
  HEX: 'hex',
  BASE64: 'base64',
};

export function randomUUID() {
  return crypto.randomUUID();
}

export async function digestStringAsync(algorithm, data, options) {
  const nodeAlg = String(algorithm).toLowerCase().replace(/[^a-z0-9]/g, '');
  const encoding = options?.encoding === 'base64' ? 'base64' : 'hex';
  return crypto.createHash(nodeAlg).update(data, 'utf8').digest(encoding);
}
`,
      };
    }

    return nextLoad(url, context);
  },
});
