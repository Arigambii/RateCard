import { createApi } from './app.mjs';
const host = process.env.API_HOST || '127.0.0.1';
const port = Number(process.env.API_PORT || 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API_PORT');
const server = createApi();
server.listen(port, host, () => console.log(`Development API listening at http://${host}:${port}/api/v1/health`));
