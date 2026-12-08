import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    // Versión publicada (para el registro de errores): el commit en GitHub.
    define: {
      __VERSION__: JSON.stringify((process.env.GITHUB_SHA ?? 'local').slice(0, 7)),
    },
    build: {
      rollupOptions: {
        output: {
          // Las librerías van en archivos propios: casi nunca cambian, así que
          // después de cada publicación el navegador las sigue teniendo guardadas
          // y sólo baja nuestro código (que es lo que cambia).
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('@firebase') || id.includes('/firebase/')) return 'firebase';
            if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) return 'react';
            if (id.includes('/motion') || id.includes('/framer-motion/')) return 'motion';
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
