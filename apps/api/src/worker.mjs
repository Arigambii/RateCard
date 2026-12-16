import { httpServerHandler } from 'cloudflare:node';
import { createApi } from './app.mjs';
import { runCreatorMediaCleanup } from './creatorMediaCleanup.mjs';

const server = createApi();
server.listen(4000);

const httpHandler = httpServerHandler({ port: 4000 });

export default {
  fetch(request, env, ctx) {
    return httpHandler.fetch(request, env, ctx);
  },
  async scheduled(_controller, env) {
    try {
      const result = await runCreatorMediaCleanup(env);
      console.log('creator-media-cleanup', JSON.stringify(result));
    } catch (error) {
      // The cleanup module reports only sanitized stage/status information.
      const message = error instanceof Error && error.message.startsWith('Cleanup ')
        ? error.message : 'Cleanup unexpected failure';
      console.error('creator-media-cleanup', message);
      throw new Error(message);
    }
  },
};
