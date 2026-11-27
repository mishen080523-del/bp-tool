import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // 允许外部网络访问（客机通过局域网/WAN 访问房主的 dev server 或部署后的站点）
    host: '0.0.0.0',
  },
})
