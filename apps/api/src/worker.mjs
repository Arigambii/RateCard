import { httpServerHandler } from 'cloudflare:node';
import { createApi } from './app.mjs';

const server = createApi();
server.listen(4000);

export default httpServerHandler({ port: 4000 });
