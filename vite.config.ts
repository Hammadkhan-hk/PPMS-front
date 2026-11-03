import {defineConfig} from 'vite';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
 plugins:[tailwindcss()],
 server:{allowedHosts:['terminal.local']},
 build:{rollupOptions:{output:{manualChunks:{charts:['recharts'],react:['react','react-dom']}}}}
});
