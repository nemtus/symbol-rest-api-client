// Type-level consumer fixture for the PUBLISHED declarations (issue #51).
// Compiled (never run) by `npm run test:types` under several `module` /
// `moduleResolution` settings with `skipLibCheck: false`, so every `.d.ts` the package
// ships is type-checked from the outside exactly as a consumer's `tsc` sees it.
import type { AxiosResponse } from 'axios';
import { AccountRoutesApi, BlockRoutesApi, Configuration, NodeRoutesApi, TransactionRoutesApi } from '@nemtus/symbol-rest-api-client-axios';
import type { NodeInfoDTO } from '@nemtus/symbol-rest-api-client-axios';

const configuration = new Configuration({ basePath: 'https://example.invalid:3001' });

// Return types are asserted, not just inferred: the bug was that the emitted return
// type itself (`globalAxios.AxiosResponse<...>`) did not resolve for the consumer.
export const nodeInfo: Promise<AxiosResponse<NodeInfoDTO>> = new NodeRoutesApi(configuration).getNodeInfo();
export const friendlyName: Promise<string> = new NodeRoutesApi(configuration).getNodeInfo().then((response) => response.data.friendlyName);

export const apis = [
  new AccountRoutesApi(configuration),
  new BlockRoutesApi(configuration),
  new TransactionRoutesApi(configuration),
] as const;
