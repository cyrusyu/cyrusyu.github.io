// Screening providers. A real consumer reporting agency (CRA) needs a signed contract and an
// FCRA permissible-purpose certification; until then only the demo provider exists.
export const demoProvider = {
  name: 'demo',
  async run() {
    return { records: [], provider: 'demo' };
  },
};

export function providerFor({ demo }) {
  if (demo) return demoProvider;
  throw new Error('No screening company is connected. Sign a contract with a consumer reporting agency and add its provider here.');
}
