// The Antares core: the shared AI brain that every Rehua product plugs into.
// Products ("editions") live in src/editions; see src/core/README.md for the plug-in contract.
export { createCore } from "./engine";
export { rehuaMode, allProviders, isProviderId, providerInfo } from "./providers";
export type * from "./types";
