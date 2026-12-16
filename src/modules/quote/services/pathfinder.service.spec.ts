import { Test } from '@nestjs/testing';
import { Pool } from '../../../database/entities';
import { PoolDiscoveryService } from '../../pool/pool-discovery.service';
import { PoolService } from '../../pool/pool.service';
import { TOKEN_ADDRESSES } from '../../../constants';
import { LiquidityGraphService } from './liquidity-graph.service';
import { PathfinderService } from './pathfinder.service';

const CHAIN_ID = 11155111;

// Arbitrary token addresses that are not configured as bridge tokens.
const TOKEN_A = '0x000000000000000000000000000000000000000a';
const TOKEN_B = '0x000000000000000000000000000000000000000b';
const TOKEN_C = '0x000000000000000000000000000000000000000c';
const TOKEN_D = '0x000000000000000000000000000000000000000d';
const TOKEN_X = '0x00000000000000000000000000000000000000ee';
const WETH = TOKEN_ADDRESSES[CHAIN_ID].WETH.toLowerCase();

let poolCounter = 0;

function makePool(token0: string, token1: string, dexId = 'uniswap_v3', fee = 3000): Pool {
  poolCounter += 1;
  return Object.assign(new Pool(), {
    id: poolCounter,
    chainId: CHAIN_ID,
    dexId,
    poolAddress: `0x${poolCounter.toString(16).padStart(40, '0')}`,
    token0,
    token1,
    fee,
    liquidity: '1000000000000000000',
    isActive: true,
  });
}

describe('PathfinderService', () => {
  let pools: Pool[];
  let pathfinder: PathfinderService;
  let discoverPoolsForPair: jest.Mock<Promise<void>, [number, string, string]>;

  beforeEach(async () => {
    pools = [];
    discoverPoolsForPair = jest.fn<Promise<void>, [number, string, string]>(async () => undefined);

    const poolService = {
      getAllPools: jest.fn(async (chainId: number) =>
        pools.filter((pool) => pool.chainId === chainId),
      ),
      getUniqueTokens: jest.fn(async () => []),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        PathfinderService,
        LiquidityGraphService,
        { provide: PoolService, useValue: poolService },
        { provide: PoolDiscoveryService, useValue: { discoverPoolsForPair } },
      ],
    }).compile();

    pathfinder = moduleRef.get(PathfinderService);
  });

  it('finds a direct route through a single pool', async () => {
    const pool = makePool(TOKEN_A, TOKEN_B);
    pools.push(pool);

    const routes = await pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_B);

    expect(routes).toHaveLength(1);
    expect(routes[0].path).toEqual([TOKEN_A, TOKEN_B]);
    expect(routes[0].totalHops).toBe(1);
    expect(routes[0].hops[0].poolAddress).toBe(pool.poolAddress);
  });

  it('routes in the reverse direction of how the pool stores its tokens', async () => {
    pools.push(makePool(TOKEN_A, TOKEN_B));

    const routes = await pathfinder.findRoutes(CHAIN_ID, TOKEN_B, TOKEN_A);

    expect(routes.map((route) => route.path)).toEqual([[TOKEN_B, TOKEN_A]]);
  });

  it('matches token addresses case-insensitively', async () => {
    pools.push(makePool(TOKEN_A, TOKEN_X));

    const routes = await pathfinder.findRoutes(
      CHAIN_ID,
      TOKEN_A.toUpperCase(),
      TOKEN_X.toUpperCase(),
    );

    expect(routes).toHaveLength(1);
    expect(routes[0].path).toEqual([TOKEN_A, TOKEN_X]);
  });

  it('finds multi-hop routes through intermediate tokens and prefers the cheapest', async () => {
    pools.push(makePool(TOKEN_A, TOKEN_C), makePool(TOKEN_C, TOKEN_B), makePool(TOKEN_A, TOKEN_B));

    const routes = await pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_B);

    expect(routes.map((route) => route.path)).toEqual([
      [TOKEN_A, TOKEN_B],
      [TOKEN_A, TOKEN_C, TOKEN_B],
    ]);
    expect(routes[0].estimatedGas).toBeLessThan(routes[1].estimatedGas);
  });

  it('estimates gas per DEX version and lists cheaper routes first', async () => {
    pools.push(makePool(TOKEN_A, TOKEN_B, 'uniswap_v3'), makePool(TOKEN_A, TOKEN_B, 'uniswap_v2'));

    const routes = await pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_B);

    expect(routes.map((route) => [route.hops[0].dexId, route.estimatedGas])).toEqual([
      ['uniswap_v2', 120_000],
      ['uniswap_v3', 150_000],
    ]);
  });

  it('does not return routes longer than three hops', async () => {
    // A -> C -> D -> X -> B is the only path and needs four hops.
    pools.push(
      makePool(TOKEN_A, TOKEN_C),
      makePool(TOKEN_C, TOKEN_D),
      makePool(TOKEN_D, TOKEN_X),
      makePool(TOKEN_X, TOKEN_B),
    );

    await expect(pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_B)).resolves.toEqual([]);

    const threeHop = await pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_X);
    expect(threeHop.map((route) => route.path)).toEqual([[TOKEN_A, TOKEN_C, TOKEN_D, TOKEN_X]]);
  });

  it('never revisits a token, including the input token', async () => {
    pools.push(makePool(TOKEN_A, TOKEN_B), makePool(TOKEN_A, TOKEN_C));

    const routes = await pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_B);

    // Without the input token marked as visited, A -> C -> A -> B was returned.
    expect(routes.map((route) => route.path)).toEqual([[TOKEN_A, TOKEN_B]]);
    for (const route of routes) {
      expect(new Set(route.path).size).toBe(route.path.length);
    }
  });

  it('returns no routes when a token has no pools', async () => {
    pools.push(makePool(TOKEN_A, TOKEN_C));

    await expect(pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_B)).resolves.toEqual([]);
  });

  it('discovers the direct pair and the pairs through bridge tokens first', async () => {
    pools.push(makePool(TOKEN_A, WETH), makePool(WETH, TOKEN_B));

    const routes = await pathfinder.findRoutes(CHAIN_ID, TOKEN_A, TOKEN_B);

    expect(routes.map((route) => route.path)).toEqual([[TOKEN_A, WETH, TOKEN_B]]);
    expect(discoverPoolsForPair).toHaveBeenCalledWith(CHAIN_ID, TOKEN_A, TOKEN_B);
    expect(discoverPoolsForPair).toHaveBeenCalledWith(CHAIN_ID, TOKEN_A, WETH);
    expect(discoverPoolsForPair).toHaveBeenCalledWith(CHAIN_ID, WETH, TOKEN_B);
  });
});
