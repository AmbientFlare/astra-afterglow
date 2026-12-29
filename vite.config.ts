import {defineConfig} from 'vitest/config';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {alias: [
    {find: '@amazon-devices/react-native-async-storage__async-storage', replacement: at('src/shims/asyncStorage.ts')},
    {find: '@astra-music/tailnet', replacement: at('src/shims/tailnet.ts')},
    {find: /^@tv\//, replacement: at('src/tv') + '/'},
  ]},
  build: {rollupOptions: {input: {player: at('player.html'), show: at('show.html'), popup: at('popup.html')}}},
  test: {environment: 'happy-dom', include: ['tests/**/*.test.{ts,tsx}']},
});
