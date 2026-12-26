import { PrismaClient } from '@prisma/client';
import { env } from './env';

declare global {
  // eslint-disable-next-line no-var
  var __digidoostPrisma: PrismaClient | undefined;
}

export const prisma =
  global.__digidoostPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  global.__digidoostPrisma = prisma;
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}
