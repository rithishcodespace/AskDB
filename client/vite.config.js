import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

function seoSiteUrlPlugin(siteUrl) {
  const cleanUrl = (siteUrl || 'https://askdb.app').replace(/\/+$/, '')
  return {
    name: 'askdb-seo-site-url',
    transformIndexHtml(html) {
      return html.replaceAll('https://askdb.app', cleanUrl)
    },
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, 'dist')
      for (const file of ['robots.txt', 'sitemap.xml']) {
        const target = path.join(distDir, file)
        if (fs.existsSync(target)) {
          const content = fs.readFileSync(target, 'utf8')
          fs.writeFileSync(target, content.replaceAll('https://askdb.app', cleanUrl), 'utf8')
        }
      }
    }
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const siteUrl = env.VITE_SITE_URL || 'https://askdb.app'

  return {
    plugins: [
      tailwindcss(),
      react(),
      seoSiteUrlPlugin(siteUrl)
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) {
              return 'vendor-echarts'
            }
            if (id.includes('node_modules/react') || id.includes('node_modules/@reduxjs') || id.includes('node_modules/redux')) {
              return 'vendor-react'
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons'
            }
          }
        }
      }
    },
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
          secure: false
        }
      }
    }
  }
})
