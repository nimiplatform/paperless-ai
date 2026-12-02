import fastify from 'fastify';
import fastifyStatic from '@fastify/static';

export async function serveDesktopShell(root: string) {
  const server = fastify();
  await server.register(fastifyStatic, { root });
  const url = await server.listen({ host: '127.0.0.1', port: 0 });
  return { url, close: () => server.close() };
}
