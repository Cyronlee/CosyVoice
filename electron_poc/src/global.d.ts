import type { RuntimeApi } from './runtime/types';

declare global {
  interface Window {
    cosyvoiceRuntime: RuntimeApi;
  }
}

export {};
