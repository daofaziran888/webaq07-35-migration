import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
// 构建产物使用相对基址（base: './'）：同一份 public 交付放进
// /editions/<印次>/ 之类的子目录后，assets 仍按当前入口相对领取，
// 不再固定请求站点根目录的 /assets。dev 仍从根目录提供。
export default defineConfig(({ command }) => ({
  plugins: [vue()],
  base: command === 'build' ? './' : '/',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    clearMocks: true,
    include: ['src/**/*.test.ts'],
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: { input: { app: 'index.html', desk: 'desk.html' } },
    sourcemap: process.env.INTERNAL_DEBUG === '1' ? 'hidden' : false,
  },
}))
