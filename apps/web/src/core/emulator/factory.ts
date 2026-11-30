import type { EmulatorCore, EmulatorCoreId } from './types';
import { FreeJ2MEAdapter } from './freej2meAdapter';
import { DemoSandboxAdapter } from './demoSandboxAdapter';

export function createEmulatorCore(coreId: EmulatorCoreId): EmulatorCore {
  switch (coreId) {
    case 'freej2me-cheerpj':
      return new FreeJ2MEAdapter();
    case 'sandbox-demo':
      return new DemoSandboxAdapter();
  }
}
