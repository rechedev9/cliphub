import * as path from 'node:path';

export const STORE_MCP_ALIAS = 'socialpro-mcp.exe';

export function isStorePackage(): boolean {
  return process.windowsStore === true;
}

export function storeMcpAliasPath(localAppData: string | undefined): string {
  if (localAppData === undefined || localAppData === '') return STORE_MCP_ALIAS;
  return path.join(localAppData, 'Microsoft', 'WindowsApps', STORE_MCP_ALIAS);
}
