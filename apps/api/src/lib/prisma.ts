import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { getActiveRlsClient } from './rls-context.js';

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

function createPrismaClient(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({
    connectionString,
  });

  return new PrismaClient({
    adapter,
  });
}

const runtimePrisma = globalForPrisma.prisma || createPrismaClient(env.DATABASE_URL);

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = runtimePrisma;
}

export function getRuntimePrisma(): PrismaClient {
  return runtimePrisma;
}

export const prisma = new Proxy(runtimePrisma, {
  get(target, property) {
    if (property === 'then') {
      return undefined;
    }

    const activeRlsClient = getActiveRlsClient();
    let source: object = target;
    if (activeRlsClient) {
      source = activeRlsClient;
    }

    const value: unknown = Reflect.get(source, property, source);
    if (typeof value === 'function') {
      return value.bind(source);
    }
    return value;
  },
}) as PrismaClient;

let adminPrisma: PrismaClient | null = null;

export function getAdminPrisma(): PrismaClient {
  if (adminPrisma) {
    return adminPrisma;
  }

  let connectionString = env.DATABASE_URL;
  if (env.DATABASE_ADMIN_URL) {
    connectionString = env.DATABASE_ADMIN_URL;
  }

  adminPrisma = createPrismaClient(connectionString);
  return adminPrisma;
}
