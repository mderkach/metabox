import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SPECS_DIR = path.join(REPO_ROOT, 'openspec', 'specs');
const REPO_BLOB_BASE = 'https://github.com/mderkach/metabox/blob/main';
const EXTERNAL_OR_ANCHOR = /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i;
const MARKDOWN_LINK = /\]\(([^)\s]+)\)/g;

function rewriteRelativeLinks(content: string, specFile: string): string {
  const specDir = path.dirname(specFile);
  return content.replaceAll(MARKDOWN_LINK, (match, rawTarget: string) => {
    if (EXTERNAL_OR_ANCHOR.test(rawTarget)) {
      return match;
    }
    const hashIndex = rawTarget.indexOf('#');
    const targetPath = hashIndex === -1 ? rawTarget : rawTarget.slice(0, hashIndex);
    const fragment = hashIndex === -1 ? '' : rawTarget.slice(hashIndex);
    const resolved = path.resolve(specDir, targetPath);
    const repoRel = path.relative(REPO_ROOT, resolved).split(path.sep).join('/');

    const specMatch = /^openspec\/specs\/([^/]+)\/spec\.md$/.exec(repoRel);
    if (specMatch) {
      return `](/specs/${specMatch[1]}${fragment})`;
    }
    return `](${REPO_BLOB_BASE}/${repoRel}${fragment})`;
  });
}

export default {
  watch: ['../../../openspec/specs/*/spec.md'],
  paths() {
    const domains = fs
      .readdirSync(SPECS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(SPECS_DIR, entry.name, 'spec.md')))
      .map((entry) => entry.name)
      .toSorted();

    return domains.map((domain) => {
      const specFile = path.join(SPECS_DIR, domain, 'spec.md');
      const raw = fs.readFileSync(specFile, 'utf8');
      return {
        params: { domain },
        content: rewriteRelativeLinks(raw, specFile),
      };
    });
  },
};
