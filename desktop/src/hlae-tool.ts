// Keep this runtime constant aligned with hlae-tool.json. The unit test compares
// both representations; build scripts consume the JSON manifest directly.
export const PINNED_HLAE_TOOL = {
  version: '2.194.0',
  archiveName: 'hlae_2_194_0.zip',
  url: 'https://github.com/advancedfx/advancedfx/releases/download/v2.194.0/hlae_2_194_0.zip',
  sha256: '82c3d4649ffcf9de93e1bc266061299280489ff465f9f2e6a38ac1877386eda1',
  treeSha256: 'f3fba33e8eb030610d78d1f7aae4334062b9089e5f1449db52222d00f1748c15',
  kind: 'zip',
  exeRel: 'HLAE.exe',
  timeoutMs: 90_000,
} as const;
