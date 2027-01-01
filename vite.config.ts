import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import postcss from 'postcss'

/**
 * For large screens (4K at 100% scaling): every length written in px in the built stylesheet is rewritten in rem
 * (16px = 1rem), so the whole interface grows in proportion when the root font size is raised (see "Big screens" in
 * index.css). At the usual 16px root nothing changes. Media queries, addresses and quoted text are left alone.
 */
function pxToRem() {
  const convert = (value: string) =>
    value
      .split(/(url\([^)]*\)|"[^"]*"|'[^']*')/)
      .map((part, i) => (i % 2 ? part : part.replace(/(?<![\w#])(-?\d*\.?\d+)px(?![\w-])/g, (_m, n) => `${Math.round((Number(n) / 16) * 100000) / 100000}rem`)))
      .join('');
  return {
    name: 'px-to-rem',
    apply: 'build' as const,
    enforce: 'post' as const,
    generateBundle(_options: unknown, bundle: Record<string, { type: string; fileName: string; source?: string | Uint8Array }>) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue;
        const root = postcss.parse(String(file.source));
        root.walkDecls((decl) => {
          if (decl.value.includes('px')) decl.value = convert(decl.value);
        });
        file.source = root.toString();
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(async ({ mode }) => {
  const plugins = [react(), tailwindcss(), pxToRem()];
  try {
    // @ts-ignore
    const m = await import('./.vite-source-tags.js');
    plugins.push(m.sourceTags());
  } catch {}

  const env = loadEnv(mode, process.cwd(), ['VITE_', 'NEXT_PUBLIC_']);
  const processEnvDefines: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    processEnvDefines[`process.env.${key}`] = JSON.stringify(value);
  }

  return {
    plugins,
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: processEnvDefines,
  };
})
