const AsyncStorage = {
  getItem: async (k: string): Promise<string | null> => localStorage.getItem(k),
  setItem: async (k: string, v: string): Promise<void> => { localStorage.setItem(k, v); },
  removeItem: async (k: string): Promise<void> => { localStorage.removeItem(k); },
};
export default AsyncStorage;
