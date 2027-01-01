// The panel's stand-in for the dashboard's session. Every request the panel makes goes to the
// plugin's routes, which the engine guards with the Lab's write rule (`lab_write`, an administrator
// or the owner), so the panel needs no user of its own: the studio shows its write controls and a
// refusal comes back as an error from the engine.

export type Me = Record<string, unknown>;

export const auth = {
  async me(): Promise<Me> {
    return {};
  },
};

export const can = (_me: Me | null | undefined, _scope: string): boolean => true;
