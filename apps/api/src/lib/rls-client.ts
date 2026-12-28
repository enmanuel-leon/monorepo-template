import type { PrismaClient } from '@prisma/client';
import { getRuntimePrisma } from './prisma.js';
import { runWithRlsStore } from './rls-context.js';
import { RLS_SESSION_VARS } from '../constants/rls.constants.js';
import { USER_ROLES } from '../constants/auth.constants.js';

export interface RlsContext {
  userId?: string | null;
  email?: string | null;
  isAdmin?: boolean;
}

export interface RlsSessionLike {
  user: {
    id: string;
    email: string;
    role?: string | null;
  };
}

export type RlsTransactionClient = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

export async function withRLS<T>(
  context: Readonly<RlsContext>,
  action: (tx: RlsTransactionClient) => Promise<T>,
): Promise<T> {
  return getRuntimePrisma().$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL ROLE ${RLS_SESSION_VARS.ROLE};`);

    if (context.userId) {
      await tx.$executeRawUnsafe(
        `SELECT set_config('${RLS_SESSION_VARS.USER_ID}', $1, true);`,
        context.userId,
      );
    } else {
      await tx.$executeRawUnsafe(`SELECT set_config('${RLS_SESSION_VARS.USER_ID}', '', true);`);
    }

    if (context.email) {
      await tx.$executeRawUnsafe(
        `SELECT set_config('${RLS_SESSION_VARS.USER_EMAIL}', $1, true);`,
        context.email,
      );
    } else {
      await tx.$executeRawUnsafe(`SELECT set_config('${RLS_SESSION_VARS.USER_EMAIL}', '', true);`);
    }

    if (context.isAdmin) {
      await tx.$executeRawUnsafe(
        `SELECT set_config('${RLS_SESSION_VARS.IS_ADMIN}', 'true', true);`,
      );
    } else {
      await tx.$executeRawUnsafe(
        `SELECT set_config('${RLS_SESSION_VARS.IS_ADMIN}', 'false', true);`,
      );
    }

    const rlsClient = tx as unknown as RlsTransactionClient;
    return runWithRlsStore(rlsClient, () => action(rlsClient));
  });
}

export async function withSessionRls<T>(
  session: Readonly<RlsSessionLike>,
  action: (tx: RlsTransactionClient) => Promise<T>,
): Promise<T> {
  let isAdmin = false;
  if (session.user.role === USER_ROLES.ADMIN) {
    isAdmin = true;
  }

  return withRLS(
    {
      userId: session.user.id,
      email: session.user.email,
      isAdmin,
    },
    action,
  );
}
