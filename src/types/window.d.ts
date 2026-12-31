import type { ConsoleApi } from '../../shared/types';

declare global {
  interface Window {
    consoleApi: ConsoleApi;
  }
}

export {};
