import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

/** The commit built (Vercel's, else the local one): sent with a feedback, to know which version it is about. */
function commit(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}


/**
 * /en: the same app, with what a shared link shows in English (Facebook, WhatsApp, Reddit and X do not run the app,
 * they read index.html's tags). The built index.html is copied to en/index.html with English tags; the app at /en
 * speaks English (src/i18n.ts).
 */
const EN = {
  title: 'Chess Trainer – learn chess, openings and puzzles',
  description:
    'Learn chess from zero in short exercises, or an opening repertoire line by line; train it against Stockfish, solve puzzles and review your Chess.com or Lichess games, move by move, without limits. Free, on your phone, even offline.',
  url: 'https://chess.shlomi.dev/en',
  image: 'https://chess.shlomi.dev/og-image-en.png?v=1',
}
function englishPage() {
  const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return {
    name: 'english-page',
    apply: 'build' as const,
    closeBundle() {
      let html = readFileSync('dist/index.html', 'utf8')
      const set = (key: 'name' | 'property', id: string, value: string) => {
        const re = new RegExp(`(<meta ${key}="${id}" content=")[^"]*(")`)
        if (!re.test(html)) throw new Error(`english-page: no <meta ${key}="${id}"> in index.html`)
        html = html.replace(re, `$1${attr(value)}$2`)
      }
      html = html.replace('<html lang="he">', '<html lang="en">').replace(/ *<link [^>]*data-he>\r?\n/g, '').replace(/ *<(p|span)[^>]* data-he>[^<]*<\/\1>/g, '')
      const canonical = '<link rel="canonical" href="https://chess.shlomi.dev/" />'
      if (!html.includes(canonical)) throw new Error('english-page: no canonical link in index.html')
      html = html.replace(canonical, `<link rel="canonical" href="${EN.url}" />`)
      // the page's title too, for what reads the page without running it (a link's preview): it is the app's at load
      html = html.replace(/<title>[^<]*<\/title>/, `<title>${EN.title}</title>`)
      // its manifest in English (the Hebrew page's names the app in Hebrew on the home screen)
      html = html.replace('/manifest.he.webmanifest', '/manifest.webmanifest')
      set('name', 'description', EN.description)
      set('property', 'og:title', EN.title)
      set('property', 'og:description', EN.description)
      set('property', 'og:url', EN.url)
      set('property', 'og:image', EN.image)
      set('property', 'og:image:alt', EN.title)
      set('property', 'og:locale', 'en_US')
      set('property', 'og:locale:alternate', 'he_IL')
      set('name', 'twitter:title', EN.title)
      set('name', 'twitter:description', EN.description)
      set('name', 'twitter:image', EN.image)
      mkdirSync('dist/en', { recursive: true })
      writeFileSync('dist/en/index.html', html)
    },
  }
}

/**
 * The Hebrew page (/) asks for the Hebrew texts with the app's code: they were asked for only once that code ran, one
 * more round trip of an empty screen on a phone. Not on /en. Only the dictionary: the openings' texts (repertoire.he,
 * 58KB) come when a screen that shows them opens (i18n.ts requireExplanations).
 */
function hebrewFirst() {
  return {
    name: 'hebrew-first',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string, ctx: { bundle?: Record<string, { type: string; facadeModuleId?: string | null }> }) {
        const files = Object.entries(ctx.bundle ?? {}).filter(([, c]) => c.type === 'chunk' && /[\\/]src[\\/]lang[\\/]he\.ts$/.test(c.facadeModuleId ?? ''));
        if (files.length !== 1) throw new Error(`hebrew-first: ${files.length} Hebrew dictionaries, not 1`);
        return html.replace('</head>', files.map(([f]) => `  <link rel="modulepreload" crossorigin href="/${f}" data-he>\n  `).join('') + '</head>');
      },
    },
  }
}

/** /openings and its pages: plain HTML from pages/he. A process of its own, as it reads the app's code (src/). */
function openingPages() {
  return {
    name: 'opening-pages',
    apply: 'build' as const,
    closeBundle() {
      execFileSync(process.execPath, ['--experimental-strip-types', 'scripts/build-pages.ts'], { stdio: 'inherit' })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), hebrewFirst(), englishPage(), openingPages()],
  // built by Vercel (its system variable): only there is Web Analytics served, at /_vercel/insights
  define: {
    'import.meta.env.VITE_ON_VERCEL': JSON.stringify(process.env.VERCEL ? '1' : ''),
    'import.meta.env.VITE_COMMIT': JSON.stringify(commit()),
  },
  build: {
    // every built file (including chunks loaded later with import(), like Firebase): public/sw.js reads it
    // to keep them all for offline use
    manifest: 'asset-manifest.json',
    rolldownOptions: {
      output: {
        // libraries change rarely: in their own file, a new version of the app does not download them again
        codeSplitting: {
          groups: [{ name: 'vendor', test: /node_modules[\/](react|react-dom|scheduler|chess\.js|react-chessboard)[\/]/ }],
        },
      },
    },
  },
})
