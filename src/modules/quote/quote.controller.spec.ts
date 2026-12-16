import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureApp } from '../../app.setup';
import { User } from '../../database/entities';
import { AuthService } from '../auth/auth.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { QuoteController } from './quote.controller';
import { QuoteParams, QuoteService } from './quote.service';

// Test-only signing key, never used outside this spec.
const JWT_SECRET = 'quote-controller-spec-signing-key';

const QUOTE_QUERY = new URLSearchParams({
  chainId: '11155111',
  fromToken: '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14',
  toToken: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
  amount: '1',
}).toString();

function makeUser(id: string, termsAccepted: boolean): User {
  return Object.assign(new User(), {
    id,
    walletAddress: '0x0000000000000000000000000000000000000001',
    termsAccepted,
  });
}

describe('QuoteController', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let users: Map<string, User>;
  const getQuote = jest.fn(async (params: QuoteParams) => ({ quoted: params.amount }));
  const signer = new JwtService({ secret: JWT_SECRET });

  function tokenFor(userId: string, secret = JWT_SECRET): string {
    return signer.sign({ sub: userId, address: '0x01', tier: 'basic' }, { secret });
  }

  beforeAll(async () => {
    users = new Map();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, load: [() => ({ JWT_SECRET })] }),
        PassportModule.register({ defaultStrategy: 'jwt' }),
      ],
      controllers: [QuoteController],
      providers: [
        JwtStrategy,
        {
          provide: AuthService,
          useValue: { validateUser: async (id: string) => users.get(id) ?? null },
        },
        { provide: QuoteService, useValue: { getQuote } },
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app, {});
    await app.listen(0, '127.0.0.1');
    baseUrl = `${await app.getUrl()}/api`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    users.clear();
    getQuote.mockClear();
  });

  it('no longer serves the unauthenticated test quote route', async () => {
    const res = await fetch(`${baseUrl}/quote/test?${QUOTE_QUERY}`);

    expect(res.status).toBe(404);
    expect(getQuote).not.toHaveBeenCalled();
  });

  it('no longer serves the unauthenticated route discovery endpoint', async () => {
    const res = await fetch(`${baseUrl}/quote/routes?${QUOTE_QUERY}`);

    expect(res.status).toBe(404);
    expect(getQuote).not.toHaveBeenCalled();
  });

  it('rejects quote requests without a token', async () => {
    const res = await fetch(`${baseUrl}/quote?${QUOTE_QUERY}`);

    expect(res.status).toBe(401);
    expect(getQuote).not.toHaveBeenCalled();
  });

  it('rejects tokens signed with another key', async () => {
    users.set('user-1', makeUser('user-1', true));

    const res = await fetch(`${baseUrl}/quote?${QUOTE_QUERY}`, {
      headers: { Authorization: `Bearer ${tokenFor('user-1', 'some-other-key')}` },
    });

    expect(res.status).toBe(401);
    expect(getQuote).not.toHaveBeenCalled();
  });

  it('rejects tokens for users that do not exist', async () => {
    const res = await fetch(`${baseUrl}/quote?${QUOTE_QUERY}`, {
      headers: { Authorization: `Bearer ${tokenFor('missing-user')}` },
    });

    expect(res.status).toBe(401);
    expect(getQuote).not.toHaveBeenCalled();
  });

  it('requires the terms to be accepted', async () => {
    users.set('user-2', makeUser('user-2', false));

    const res = await fetch(`${baseUrl}/quote?${QUOTE_QUERY}`, {
      headers: { Authorization: `Bearer ${tokenFor('user-2')}` },
    });

    expect(res.status).toBe(403);
    expect(getQuote).not.toHaveBeenCalled();
  });

  it('returns a quote for an authenticated user who accepted the terms', async () => {
    users.set('user-3', makeUser('user-3', true));

    const res = await fetch(`${baseUrl}/quote?${QUOTE_QUERY}`, {
      headers: { Authorization: `Bearer ${tokenFor('user-3')}` },
    });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ quoted: '1' });
    expect(getQuote).toHaveBeenCalledWith(
      expect.objectContaining({ chainId: 11155111, amount: '1', type: 'exactInput' }),
    );
  });
});
