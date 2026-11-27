import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // 相对路径，确保 GitHub Pages 子路径部署时资源路径正确
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    // 允许外部网络访问（客机通过局域网/WAN 访问房主的 dev server 或部署后的站点）
    host: '0.0.0.0',
  },
})
