import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'vite';

const output = await build({
  configFile: false,
  logLevel: 'error',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': '""',
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': '""',
    'import.meta.env.VITE_PUBLIC_SIGNUP': '""',
    'import.meta.env.VITE_TURNSTILE_SITE_KEY': '""',
    'import.meta.env.VITE_LOCAL_PRIVATE': '""'
  },
  build: {
    write: false,
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true } }
  }
});

const assets = output.output;
const html = assets.find((item) => item.fileName === 'index.html')?.source;
const css = assets.find((item) => item.fileName.endsWith('.css'))?.source;
const script = assets.find((item) => item.type === 'chunk')?.code;
if (typeof html !== 'string' || typeof css !== 'string' || !script) throw new Error('Demo build assets are missing.');
const preview = html
  .replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/, () =>
    `<script type="module">${script.replace(/<\/script/gi, '<\\/script')}</script>`)
  .replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace('href="./"', 'href="#"');

await mkdir('dist-demo', { recursive: true });
await writeFile('dist-demo/secondhand-demo.html', preview);
console.log('Created dist-demo/secondhand-demo.html');
