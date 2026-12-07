import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { httpServer } from './create-app';

export interface GraphqlResponse<TData = Record<string, unknown>> {
  data?: TData | null;
  errors?: { message: string; extensions?: { code?: string } & Record<string, unknown> }[];
}

/** Sends a GraphQL operation and returns the parsed body (GraphQL errors still answer HTTP 200/400). */
export async function graphql<TData = Record<string, unknown>>(
  app: INestApplication,
  query: string,
  token?: string,
): Promise<GraphqlResponse<TData>> {
  const call = request(httpServer(app)).post('/graphql').send({ query });
  const response = await (token === undefined
    ? call
    : call.set('Authorization', `Bearer ${token}`));
  return response.body as GraphqlResponse<TData>;
}

export interface Session {
  accessToken: string;
  user: { id: string; email: string; fullName: string };
}

/** Registers a user through the real REST endpoint and returns the session. */
export async function signUp(
  app: INestApplication,
  email: string,
  fullName = 'Test User',
): Promise<Session> {
  const response = await request(httpServer(app))
    .post('/auth/register')
    .send({ email, password: 'correct-horse-battery', fullName })
    .expect(201);
  return response.body as Session;
}
