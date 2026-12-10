import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApiRequest } from '../server/apiCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleApiRequest(req, res, {
    runtime: 'serverless',
    wsAvailable: false,
  });
}
