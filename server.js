import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 4200);
createApp({ spaDir: new URL('./dist/', import.meta.url) }).listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`Lab 8 HTTP server listening on port ${port}`);
});
