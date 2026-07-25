import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig({
    plugins: [viteSingleFile()],
    // We ship one self-contained HTML file; public/ has nothing we reference, and
    // Vite would otherwise copy it into dist/ verbatim alongside the bundled file.
    publicDir: false,
})
