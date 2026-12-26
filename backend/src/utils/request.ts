import { Request } from 'express';

export function paramStr(req: Request, name = 'id'): string {
  const val = req.params?.[name];
  if (Array.isArray(val)) return String(val[0] ?? '');
  return String(val ?? '');
}
