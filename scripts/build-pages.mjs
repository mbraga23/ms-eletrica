import { copyFile, lstat, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');
const files = [
  'index.html', '404.html', 'CNAME', 'robots.txt', 'sitemap.xml',
  'google9db414ac277743df.html', '_headers', '_routes.json',
  'automacao/index.html', 'cartao/index.html', 'cftv/index.html',
  'contato/index.html', 'iluminacao/index.html', 'wallbox/index.html', 'privacidade/index.html',
  'cartao/contato.vcf', 'js/lead-attribution.js', 'js/lead-consent.js',
  'js/privacy-config.js', 'js/google-measurement.js', 'js/wallbox-campaign-label.js', 'css/privacy.css',
  'css/site.css', 'js/site.js', 'fonts/OFL.txt',
];

for (const directory of ['img', 'cartao/assets', 'fonts']) {
  const entries = await readdir(join(root, directory), { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && /\.(?:avif|gif|jpe?g|png|webp|woff2)$/i.test(entry.name)) {
      files.push(directory + '/' + entry.name);
    }
  }
}

// Refuse to build into an existing directory so stale assets cannot be uploaded.
await mkdir(output);
for (const file of files.sort()) {
  const source = join(root, file);
  if (!(await lstat(source)).isFile()) throw new Error('Arquivo público inválido: ' + file);
  const target = join(output, file);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target);
}
console.log(files.join('\n'));
console.log(`${files.length} arquivos preparados em dist/`);
