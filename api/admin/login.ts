import type { ServerResponse } from 'node:http';
import { dispatchToExpress, type VercelNodeRequest } from '../_lib/backend.js';

export default async function handler(
  req: VercelNodeRequest,
  res: ServerResponse
): Promise<void> {
  await dispatchToExpress(req, res, '/api/admin/login');
}
