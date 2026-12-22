import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(() => {
  const isSingleFile = process.env.BUILD_SINGLE === 'true';
  const plugins: any[] = [react(), tailwindcss()];

  if (isSingleFile) {
    plugins.push(viteSingleFile());
  }

  return {
    plugins,
    build: {
      outDir: isSingleFile ? 'dist-single' : 'dist',
      target: 'es2022',
      minify: 'esbuild',
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 4000,
      rollupOptions: isSingleFile
        ? undefined
        : {
            output: {
              manualChunks(id) {
                if (!id.includes('node_modules')) return;
                if (id.includes('firebase')) return 'vendor-firebase';
                if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
                if (id.includes('xlsx')) return 'vendor-xlsx';
                if (id.includes('jspdf') || id.includes('html2canvas') || id.includes('dompurify') || id.includes('canvg') || id.includes('core-js')) return 'vendor-pdf';
                if (id.includes('lucide-react') || id.includes('motion') || id.includes('framer-motion')) return 'vendor-ui';
                if (id.includes('react') || id.includes('scheduler')) return 'vendor-react';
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
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
